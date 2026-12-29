'use strict';
/**
 * Carrega os arquivos .gs do Apps Script num contexto Node (vm) com simulações
 * (mocks) dos serviços do Google: Utilities, CacheService, PropertiesService,
 * LockService, MailApp, SpreadsheetApp, ContentService. Assim a lógica real é
 * testada sem precisar do Google.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const crypto = require('crypto');

const GS_DIR = path.join(__dirname, '..', 'apps-script');
const ARQUIVOS = ['Config.gs', 'Util.gs', 'Auth.gs', 'Dados.gs', 'Api.gs'];

const assinado = (buf) => Array.from(buf, (b) => (b > 127 ? b - 256 : b));
const deBytes = (bytes) => Buffer.from(bytes.map((b) => (b < 0 ? b + 256 : b)));

function criarAmbiente(opcoes = {}) {
  const relogio = { agora: opcoes.inicio || Date.UTC(2026, 11, 29, 16, 0, 0) };
  const saidaEmails = [];
  const propriedades = {};
  const contadores = { sleep: 0, mailsEnviados: 0 };
  const bancos = {}; // id -> planilha

  class DataMock extends Date {
    constructor(...a) { if (a.length) super(...a); else super(relogio.agora); }
    static now() { return relogio.agora; }
  }

  const novoBlob = (dados, tipo, nome) => {
    const bytes = typeof dados === 'string' ? assinado(Buffer.from(dados, 'utf8')) : dados;
    return {
      getBytes: () => bytes,
      getDataAsString: () => deBytes(bytes).toString('utf8'),
      getContentType: () => tipo || 'application/octet-stream',
      getName: () => nome || 'blob'
    };
  };

  const Utilities = {
    Charset: { UTF_8: 'UTF-8' },
    computeHmacSha256Signature: (msg, chave) => assinado(crypto.createHmac('sha256', chave).update(msg).digest()),
    getUuid: () => crypto.randomUUID(),
    base64EncodeWebSafe: (texto) => Buffer.from(texto, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
    base64DecodeWebSafe: (b64) => assinado(Buffer.from(b64.replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
    base64Encode: (bytes) => deBytes(bytes).toString('base64'),
    base64Decode: (b64) => assinado(Buffer.from(b64, 'base64')),
    newBlob: novoBlob,
    gzip: (blob) => novoBlob(assinado(zlib.gzipSync(deBytes(blob.getBytes()))), 'application/x-gzip', 'd.gz'),
    ungzip: (blob) => novoBlob(assinado(zlib.gunzipSync(deBytes(blob.getBytes())))),
    formatDate: (d) => {
      const p = new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
      }).formatToParts(d).reduce((o, x) => (o[x.type] = x.value, o), {});
      return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}:${p.second}`;
    },
    sleep: () => { contadores.sleep++; }
  };

  const armazenamentoCache = new Map();
  const cache = {
    get: (k) => {
      const e = armazenamentoCache.get(k);
      if (!e) return null;
      if (e.exp <= relogio.agora) { armazenamentoCache.delete(k); return null; }
      return e.v;
    },
    put: (k, v, ttl = 600) => {
      if (k.length > 250) throw new Error('chave de cache > 250');
      if (String(v).length > 100 * 1024) throw new Error('valor de cache > 100KB');
      armazenamentoCache.set(k, { v: String(v), exp: relogio.agora + ttl * 1000 });
    },
    putAll: (mapa, ttl = 600) => Object.keys(mapa).forEach((k) => cache.put(k, mapa[k], ttl)),
    getAll: (ks) => ks.reduce((o, k) => { const v = cache.get(k); if (v != null) o[k] = v; return o; }, {}),
    remove: (k) => armazenamentoCache.delete(k),
    removeAll: (ks) => ks.forEach((k) => armazenamentoCache.delete(k))
  };

  const criarPlanilha = (id, nome, abas) => {
    const ss = {
      _id: id,
      getName: () => nome,
      getSheets: () => abas,
      getSheetByName: (n) => abas.find((s) => s.getName() === n) || null,
      insertSheet: (n) => { const s = criarAba(n, []); abas.push(s); return s; }
    };
    bancos[id] = ss;
    return ss;
  };
  const criarAba = (nome, valores, oculta = false) => ({
    getName: () => nome,
    isSheetHidden: () => oculta,
    getDataRange: () => ({ getDisplayValues: () => valores.map((l) => l.slice()) }),
    appendRow: (l) => { valores.push(l); },
    setFrozenRows: () => {},
    _valores: valores
  });

  const ctx = vm.createContext({
    console: { log() {}, error() {}, warn() {} },
    Date: DataMock,
    Utilities,
    CacheService: { getScriptCache: () => cache },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in propriedades ? propriedades[k] : null),
        setProperty: (k, v) => { propriedades[k] = v; }
      })
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    MailApp: {
      sendEmail: (o) => { contadores.mailsEnviados++; saidaEmails.push(o); },
      getRemainingDailyQuota: () => (opcoes.cotaEmail != null ? opcoes.cotaEmail : 100)
    },
    SpreadsheetApp: { openById: (id) => { if (!bancos[id]) throw new Error('Sem acesso à planilha ' + id); return bancos[id]; } },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (s) => ({ getContent: () => s, setMimeType() { return this; } })
    }
  });

  for (const arq of ARQUIVOS) {
    vm.runInContext(fs.readFileSync(path.join(GS_DIR, arq), 'utf8'), ctx, { filename: arq });
  }

  const chamar = (expr) => vm.runInContext(expr, ctx);
  const api = {
    ctx, relogio, saidaEmails, propriedades, contadores, criarPlanilha, criarAba, cache, armazenamentoCache,
    /** executa uma função global do .gs com argumentos JSON-serializáveis */
    fn(nome, ...args) {
      ctx.__args = args;
      return chamar(`${nome}(...__args)`);
    },
    /** simula um POST na API e devolve o JSON de resposta */
    post(corpo) {
      ctx.__e = { postData: { contents: typeof corpo === 'string' ? corpo : JSON.stringify(corpo) } };
      return JSON.parse(chamar('doPost(__e)').getContent());
    },
    avancar(ms) { relogio.agora += ms; }
  };
  return api;
}

module.exports = { criarAmbiente };
