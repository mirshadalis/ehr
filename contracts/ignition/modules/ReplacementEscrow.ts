import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';

export default buildModule('ReplacementEscrow', (module) => {
  const registryAddress = module.getParameter<string>('registryAddress');
  const escrow = module.contract('ConsultationEscrow', [registryAddress]);
  return { escrow };
});
