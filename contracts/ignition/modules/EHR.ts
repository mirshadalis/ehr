import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';

export default buildModule('EHR', (module) => {
  const registry = module.contract('EHRRegistry');
  const escrow = module.contract('ConsultationEscrow', [registry]);
  return { registry, escrow };
});
