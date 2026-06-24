require('dotenv').config();

const express = require('express');
const DocuSignService = require('./services/docusignService');

const app = express();
// Mudamos a porta fixamente para 3042 para fugir de qualquer conflito
const port = 3042;

app.use(express.json());

const dsService = new DocuSignService();

// Rota 1: Validação de vida do servidor (Saber se é o nosso mesmo)
app.get('/', (req, res) => {
  res.send('✅ RECEPCIONISTA DOCUSIGN ONLINE NA PORTA 3042!');
});

// Rota 2: O teste de autenticação real
app.get('/api/test-auth', async (req, res) => {
  try {
    console.log('Iniciando teste de autenticação com a DocuSign...');
    
    await dsService.getApiClient();
    
    console.log('Autenticação bem sucedida!');
    res.status(200).json({
      status: 'success',
      message: 'Conectado à DocuSign com sucesso!',
      accountId: dsService.accountId,
      basePath: dsService.basePath
    });
  } catch (error) {
    console.error('Erro na autenticação:', error.message);
    res.status(500).json({
      status: 'error',
      message: error.message
    });
  }
});

app.post('/api/envelopes', async (req, res) => {
  try {
    const { base64Pdf, fileName, signerEmail, signerName } = req.body;

    if (!base64Pdf || !signerEmail || !signerName) {
      return res.status(400).json({
        status: 'error',
        message: 'Campos obrigatorios: base64Pdf, signerEmail e signerName.'
      });
    }

    const envelopeResult = await dsService.sendEnvelopeFromBase64({
      base64Pdf,
      fileName,
      signerEmail,
      signerName
    });

    return res.status(201).json({
      status: 'success',
      message: 'Envelope criado e enviado com sucesso!',
      envelopeId: envelopeResult.envelopeId,
      statusDateTime: envelopeResult.statusDateTime
    });
  } catch (error) {
    console.error('Erro ao criar/enviar envelope:', error);
    return res.status(500).json({
      status: 'error',
      message: error.message
    });
  }
});

app.get('/api/envelopes/:envelopeId/documents/:documentId', async (req, res) => {
  try {
    const { envelopeId, documentId } = req.params;

    const documentBuffer = await dsService.getEnvelopeDocument(envelopeId, documentId);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename=documento_assinado.pdf');

    return res.send(documentBuffer);
  } catch (error) {
    console.error('Erro ao baixar documento do envelope:', error);
    return res.status(500).json({
      status: 'error',
      message: error.message
    });
  }
});

app.listen(port, () => {
  console.log(`🚀 Servidor DocuSign-Fluig rodando na porta ${port}`);
  console.log(`👉 Teste de vida em: http://localhost:${port}/`);
  console.log(`👉 Teste de Auth em: http://localhost:${port}/api/test-auth`);
});