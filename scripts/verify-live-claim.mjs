import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, getAddress, http, parseEventLogs } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { baseSepolia } from 'viem/chains';
import deployment from '../contracts/abi/base-sepolia.json' with { type: 'json' };
import escrowAbi from '../contracts/abi/ConsultationEscrow.json' with { type: 'json' };
import registryAbi from '../contracts/abi/EHRRegistry.json' with { type: 'json' };

async function verifyClaim() {
  const fixture = JSON.parse(readFileSync(new URL('../.env.claim-fixture.json', import.meta.url), 'utf8'));
  const doctor = privateKeyToAccount(process.env.EHR_CLAIM_DOCTOR_KEY);
  const patient = privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY);
  assert.equal(doctor.address, getAddress(fixture.doctor));
  assert.equal(patient.address, getAddress(fixture.patient));
  const known = [deployment.ConsultationEscrow, ...deployment.legacyEscrows.map(({ address }) => address)];
  const escrow = { address: getAddress(fixture.escrow), abi: escrowAbi };
  assert.ok(known.map((address) => getAddress(address)).includes(escrow.address));

  const transport = http(process.env.BASE_SEPOLIA_RPC_URL);
  const rpc = createPublicClient({ chain: baseSepolia, transport });
  assert.equal(await rpc.getChainId(), baseSepolia.id);
  const id = BigInt(fixture.id);
  const receipt = await rpc.getTransactionReceipt({ hash: fixture.bookingHash });
  assert.equal(receipt.status, 'success');
  const events = parseEventLogs({ abi: escrowAbi, eventName: 'Booked', logs: receipt.logs });
  const booking = events.find((event) => getAddress(event.address) === escrow.address && event.args.id === id);
  assert.ok(booking);
  assert.equal(getAddress(booking.args.doctor), doctor.address);
  assert.equal(getAddress(booking.args.patient), patient.address);
  assert.equal(booking.args.amountWei, 1n);
  const eligible = booking.args.slotStart + 3n * 86400n;
  assert.equal(eligible, BigInt(fixture.claimAt));
  const appointment = () => rpc.readContract({ ...escrow, functionName: 'appointments', args: [id] });
  const status = (await appointment())[5];
  assert.ok(status === 1 || status === 4, 'Fixture must be booked or already claimed');

  if (status === 1 && (await rpc.getBlock()).timestamp < eligible) {
    console.log('Claim pending until ' + new Date(Number(eligible) * 1000).toISOString());
    return;
  }

  async function submit(account, contract, functionName, args) {
    const { request } = await rpc.simulateContract({ ...contract, account, functionName, args });
    const signer = createWalletClient({ account, chain: baseSepolia, transport });
    const hash = await signer.writeContract(request);
    console.log(functionName, hash);
    assert.equal((await rpc.waitForTransactionReceipt({ hash })).status, 'success');
  }

  if (status === 1) await submit(doctor, escrow, 'claim', [id]);
  assert.equal((await appointment())[5], 4);
  const registry = { address: deployment.EHRRegistry, abi: registryAbi };
  if (await rpc.readContract({ ...registry, functionName: 'doctorStatus', args: [doctor.address] }) === 2) {
    await submit(patient, registry, 'suspendDoctor', [doctor.address]);
  }
  console.log('Live claim verified and disposable doctor retired.');
}

verifyClaim().catch((error) => {
  console.error('Claim verification failed.', error.shortMessage ?? error.code ?? error.name);
  process.exitCode = 1;
});
