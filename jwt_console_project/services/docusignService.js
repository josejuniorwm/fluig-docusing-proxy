const docusign = require('docusign-esign');
const fs = require('fs');
const path = require('path');

class DocuSignService {
  constructor() {
    this.accessToken = null;
    this.tokenExpiry = null;
    this.apiClient = null;
    this.basePath = null;
    this.accountId = null;

    // Load environment variables
    this.clientId = process.env.DS_CLIENT_ID;
    this.impersonatedUserId = process.env.DS_IMPERSONATED_USER_ID;
    this.rsaKeyPairId = process.env.DS_RSA_KEYPAIR_ID;
    this.oauthServer = process.env.DS_OAUTH_SERVER || 'account-d.docusign.com';

    // Read private key from file - FIX: Lendo como utf8 e aplicando trim()
    this.privateKeyPath = path.resolve(__dirname, '../private.key');
    try {
      const rawKey = fs.readFileSync(this.privateKeyPath, 'utf8');
      this.rsaKey = rawKey.trim();
    } catch (error) {
      throw new Error(`Failed to read private key from ${this.privateKeyPath}: ${error.message}`);
    }
  }

  /**
   * Request JWT token from DocuSign OAuth server
   */
  async requestJWTToken() {
    const jwtLifeSec = 600; // 10 minutes
    const scopes = ['signature', 'impersonation'];

    try {
      const dsApi = new docusign.ApiClient();
      // Ajuste importante: setOAuthBasePath espera apenas o domínio (ex: account-d.docusign.com)
      dsApi.setOAuthBasePath(this.oauthServer);

      const results = await dsApi.requestJWTUserToken(
        this.clientId,
        this.impersonatedUserId,
        scopes,
        this.rsaKey,
        jwtLifeSec
      );

      this.accessToken = results.body.access_token;
      this.tokenExpiry = Date.now() + (jwtLifeSec * 1000) - 60000;

      return this.accessToken;
    } catch (error) {
      // Se houver erro de consentimento, exibimos a URL no console para você clicar
      if (error?.response?.body?.error === 'consent_required') {
        const consentUrl = `https://${this.oauthServer}/oauth/auth?response_type=code&scope=signature%20impersonation&client_id=${this.clientId}&redirect_uri=https://developers.docusign.com`;
        console.error('⚠️ CONSENTIMENTO NECESSÁRIO! Acesse esta URL e aceite: ', consentUrl);
      }
      throw error;
    }
  }

  /**
   * Get user info and extract account details
   */
  async getUserInfo(accessToken) {
    try {
      const dsApi = new docusign.ApiClient();
      dsApi.setOAuthBasePath(this.oauthServer);
      
      const userInfoResults = await dsApi.getUserInfo(accessToken);
      const userInfo = userInfoResults.accounts.find(account => account.isDefault === 'true');

      if (!userInfo) {
        throw new Error('No default account found for user');
      }

      this.accountId = userInfo.accountId;
      this.basePath = `${userInfo.baseUri}/restapi`;

      return { accountId: this.accountId, basePath: this.basePath };
    } catch (error) {
      throw error;
    }
  }

  isTokenExpired() {
    return !this.accessToken || !this.tokenExpiry || Date.now() >= this.tokenExpiry;
  }

  async getApiClient() {
    if (this.isTokenExpired()) {
      await this.requestJWTToken();
      await this.getUserInfo(this.accessToken);
    }

    this.apiClient = new docusign.ApiClient();
    this.apiClient.setBasePath(this.basePath);
    this.apiClient.addDefaultHeader('Authorization', `Bearer ${this.accessToken}`);

    return this.apiClient;
  }
}

module.exports = DocuSignService;