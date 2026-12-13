import { configVariable, defineConfig } from 'hardhat/config';
import ignition from '@nomicfoundation/hardhat-ignition';
import verify from '@nomicfoundation/hardhat-verify';

export default defineConfig({
  plugins: [ignition, verify],
  solidity: '0.8.28',
  networks: {
    baseSepolia: {
      type: 'http',
      chainType: 'op',
      chainId: 84532,
      url: configVariable('BASE_SEPOLIA_RPC_URL'),
      accounts: [configVariable('DEPLOYER_PRIVATE_KEY')],
    },
  },
});
