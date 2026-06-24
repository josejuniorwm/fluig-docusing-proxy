require('dotenv').config();
const DocuSignService = require('./services/docusignService');

async function test() {
    const ds = new DocuSignService();
    try {
        await ds.getApiClient();
        console.log('✅ Autenticação com DocuSign realizada com sucesso!');
        console.log('Account ID:', ds.getAccountId());
    } catch (e) {
        console.error('❌ Erro:', e.message);
    }
}
test();