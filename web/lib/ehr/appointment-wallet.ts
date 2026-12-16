import { ApiError, apiUrl, describeApiStatus } from "./api-url";
import { createWalletClient, custom, getAddress, parseAbi, toHex } from "viem";
import type { Address, EIP1193Provider, Hex } from "viem";
import { baseSepolia } from "viem/chains";
import deployment from "../../../contracts/abi/base-sepolia.json";
import { chainClient, registry } from "./wallet-encryption";

export const activeEscrowAddress = getAddress(deployment.ConsultationEscrow);

const escrow = {
  address: activeEscrowAddress,
  abi: parseAbi([
    "function fees(address doctor) view returns (uint256 amountWei, bool configured)",
    "function setFee(uint256 amountWei)",
    "function publishSlot(bytes32 slotId, uint64 slotStart)",
    "function withdrawSlot(bytes32 slotId)",
    "function book(address doctor, bytes32 slotId, uint64 slotStart) payable returns (uint256)",
    "function complete(uint256 id)",
    "function cancel(uint256 id)",
    "function claim(uint256 id)",
    "function dispute(uint256 id)",
    "function resolve(uint256 id, bool payDoctor)",
  ]),
};

export type Slot = { slotId: Hex; slotStart: string; amountWei: string };
export type Appointment = Slot & {
  escrow: Address;
  id: string;
  patient: Address;
  doctor: Address;
  status: string;
  transactionHash: Hex;
};

export function appointmentKey(appointment: Appointment) {
  return `${appointment.escrow.toLowerCase()}:${appointment.id}`;
}

export function isLegacyEscrow(address: Address): boolean {
  return getAddress(address) !== activeEscrowAddress;
}

export class AppointmentWallet {
  constructor(
    private provider: EIP1193Provider,
    readonly account: Address,
  ) {}

  private async request(path: string, init?: RequestInit) {
    const response = await fetch(apiUrl(path), {
      ...init,
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) {
      if (path === "/appointments" && init?.method === "POST" && response.status === 409) {
        throw new ApiError(
          "No finalized booking for this wallet and transaction hash yet. Wait for Base Sepolia finality and retry verification.",
          409,
        );
      }
      let detail: string | undefined;
      try {
        const body = (await response.json()) as { message?: string; error?: string };
        detail = typeof body.message === "string" ? body.message : body.error;
      } catch {
        // Ignore non-JSON error
      }
      throw new ApiError(
        detail || describeApiStatus(response.status, "Appointment request failed"),
        response.status,
      );
    }
    return response.json();
  }

  slots(doctor: Address): Promise<Slot[]> {
    return this.request("/slots?doctor=" + doctor);
  }

  appointments(): Promise<Appointment[]> {
    return this.request("/appointments");
  }

  verify(txHash: Hex): Promise<Appointment> {
    return this.request("/appointments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ txHash }),
    });
  }

  private async signer() {
    const client = chainClient(this.provider);
    if ((await client.getChainId()) !== baseSepolia.id) {
      throw new Error("Select Base Sepolia");
    }
    const signer = createWalletClient({
      account: this.account,
      chain: baseSepolia,
      transport: custom(this.provider),
    });
    return { client, signer };
  }

  async getFee(doctor: Address = this.account): Promise<{ amountWei: bigint; configured: boolean }> {
    const client = chainClient(this.provider);
    if ((await client.getChainId()) !== baseSepolia.id) {
      throw new Error("Select Base Sepolia");
    }
    const [amountWei, configured] = await client.readContract({
      ...escrow,
      functionName: "fees",
      args: [doctor],
    });
    return { amountWei, configured };
  }

  async setFee(amount: bigint): Promise<Hex> {
    const { client, signer } = await this.signer();
    const hash = await signer.writeContract({
      ...escrow,
      functionName: "setFee",
      args: [amount],
    });
    if ((await client.waitForTransactionReceipt({ hash })).status !== "success") {
      throw new Error("Fee update reverted");
    }
    return hash;
  }

  async publish(start: bigint): Promise<Hex> {
    const { client, signer } = await this.signer();
    const hash = await signer.writeContract({
      ...escrow,
      functionName: "publishSlot",
      args: [toHex(start, { size: 32 }), start],
    });
    if ((await client.waitForTransactionReceipt({ hash })).status !== "success") {
      throw new Error("Slot publication reverted");
    }
    return hash;
  }

  async withdraw(id: Hex): Promise<Hex> {
    const { client, signer } = await this.signer();
    const hash = await signer.writeContract({
      ...escrow,
      functionName: "withdrawSlot",
      args: [id],
    });
    if ((await client.waitForTransactionReceipt({ hash })).status !== "success") {
      throw new Error("Slot withdrawal reverted");
    }
    return hash;
  }

  async book(doctor: Address, slot: Slot): Promise<Hex> {
    const { client, signer } = await this.signer();
    const registered = await client.readContract({
      ...registry,
      functionName: "registeredPatient",
      args: [this.account],
    });
    if (!registered) {
      const registration = await signer.writeContract({
        ...registry,
        functionName: "registerPatient",
      });
      if ((await client.waitForTransactionReceipt({ hash: registration })).status !== "success") {
        throw new Error("On-chain registration failed");
      }
    }
    const { request } = await client.simulateContract({
      ...escrow,
      account: this.account,
      functionName: "book",
      args: [doctor, slot.slotId, BigInt(slot.slotStart)],
      value: BigInt(slot.amountWei),
    });
    return signer.writeContract(request);
  }

  private bookingContract(appointment: Appointment) {
    const address = getAddress(appointment.escrow);
    if (
      address !== escrow.address &&
      !deployment.legacyEscrows.some((legacy) => getAddress(legacy.address) === address)
    ) {
      throw new Error("Unknown appointment escrow");
    }
    return { ...escrow, address };
  }

  async resolve(appointment: Appointment, payDoctor: boolean): Promise<Hex> {
    const { client, signer } = await this.signer();
    const hash = await signer.writeContract({
      ...this.bookingContract(appointment),
      functionName: "resolve",
      args: [BigInt(appointment.id), payDoctor],
    });
    if ((await client.waitForTransactionReceipt({ hash })).status !== "success") {
      throw new Error("Dispute resolution reverted");
    }
    return hash;
  }

  async settle(
    action: "complete" | "cancel" | "claim" | "dispute",
    appointment: Appointment,
  ): Promise<Hex> {
    const { client, signer } = await this.signer();
    const hash = await signer.writeContract({
      ...this.bookingContract(appointment),
      functionName: action,
      args: [BigInt(appointment.id)],
    });
    if ((await client.waitForTransactionReceipt({ hash })).status !== "success") {
      throw new Error("Escrow action reverted");
    }
    return hash;
  }
}
