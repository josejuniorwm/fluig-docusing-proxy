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

  async sendEnvelopeFromBase64({ base64Pdf, fileName, signerEmail, signerName }) {
    const apiClient = await this.getApiClient();
    const envelopesApi = new docusign.EnvelopesApi(apiClient);

    // 1. Cria o documento a partir do Base64
    const doc = new docusign.Document();
    doc.documentBase64 = base64Pdf;
    doc.name = fileName || 'Documento para Assinatura.pdf';
    doc.fileExtension = 'pdf';
    doc.documentId = '1';

    // 2. Define o Assinante (Destinatario)
    const signer = docusign.Signer.constructFromObject({
      email: signerEmail,
      name: signerName,
      recipientId: '1',
      routingOrder: '1'
    });

    // 3. Cria a aba de assinatura (Onde o cara vai clicar para assinar)
    // Aqui usamos o "SignHere" simples. Ele pode ser posicionado por texto ou coordenadas.
    const signHere = docusign.SignHere.constructFromObject({
      anchorString: '/Assinatura/', // Procura o texto "/Assinatura/" no PDF para colar a assinatura ali
      anchorUnits: 'pixels',
      anchorYOffset: '10',
      anchorXOffset: '20'
    });

    const tabs = docusign.Tabs.constructFromObject({ signHereTabs: [signHere] });
    signer.tabs = tabs;

    // 4. Junta tudo no Envelope
    const env = docusign.EnvelopeDefinition.constructFromObject({
      emailSubject: 'Por favor, assine o documento do Fluig',
      documents: [doc],
      recipients: { signers: [signer] },
      status: 'sent' // 'sent' envia na hora. 'created' deixa como rascunho.
    });

    // 5. Dispara para a API da DocuSign
    console.log(`Disparando envelope para ${signerEmail}...`);
    const results = await envelopesApi.createEnvelope(this.accountId, { envelopeDefinition: env });
    return results;
  }

  async getEnvelopeDocument(envelopeId, documentId = '1') {
    const apiClient = await this.getApiClient();
    const envelopesApi = new docusign.EnvelopesApi(apiClient);
    const documentBuffer = await envelopesApi.getDocument(this.accountId, envelopeId, documentId);
    return documentBuffer;
  }
}

module.exports = DocuSignService;