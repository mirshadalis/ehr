import { configVariable, defineConfig } from 'hardhat/config';

export default defineConfig({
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
