/** Funções auxiliares — sem acesso a planilhas. */

// ---------- texto ----------
function semAcento_(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Chave de comparação: sem acento, maiúsculas, espaços colapsados. */
function chaveTexto_(s) {
  return semAcento_(s).toUpperCase().replace(/\s+/g, ' ').trim();
}

function normalizarEmail_(s) {
  return String(s == null ? '' : s).trim().toLowerCase();
}

function emailValido_(s) {
  return s.length <= 254 && /^[^\s@<>()\[\],;:"\\]+@[^\s@<>()\[\],;:"\\]+\.[^\s@<>()\[\],;:"\\]+$/.test(s);
}

// ---------- horas ----------
/** "H:MM:SS" | "HH:MM" | "-" | "" => segundos. Texto fora do padrão => 0. */
function parseDuracao_(valor) {
  var s = String(valor == null ? '' : valor).trim();
  if (!s || s === '-') return 0;
  var m = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(s);
  if (!m) return 0;
  return (+m[1]) * 3600 + (+m[2]) * 60 + (+(m[3] || 0));
}

/** true se o texto é uma duração reconhecível, vazio ou "-" (ou seja: ler como 0 é seguro). */
function duracaoLegivel_(valor) {
  var s = String(valor == null ? '' : valor).trim();
  return !s || s === '-' || /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.test(s);
}

/** segundos => "H:MM" (horas podem passar de 24). */
function formatarHM_(seg) {
  seg = Math.max(0, Math.round(seg || 0));
  var h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60);
  return h + ':' + (m < 10 ? '0' : '') + m;
}

// ---------- criptografia / token ----------
function hex_(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
    out += (b < 16 ? '0' : '') + b.toString(16);
  }
  return out;
}

function hmac_(mensagem, chave) {
  return hex_(Utilities.computeHmacSha256Signature(mensagem, chave));
}

/** Comparação em tempo constante (evita vazar, pelo tempo, quantos caracteres batem). */
function iguaisSeguro_(a, b) {
  a = String(a); b = String(b);
  var diff = a.length ^ b.length;
  var n = Math.max(a.length, b.length);
  for (var i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function b64urlTexto_(texto) {
  return Utilities.base64EncodeWebSafe(texto, Utilities.Charset.UTF_8).replace(/=+$/, '');
}

function b64urlLer_(b64) {
  var pad = b64.length % 4 ? new Array(5 - (b64.length % 4)).join('=') : '';
  return Utilities.newBlob(Utilities.base64DecodeWebSafe(b64 + pad)).getDataAsString('UTF-8');
}

/** Número inteiro aleatório com N dígitos (com zeros à esquerda), a partir de UUIDs v4. */
function codigoAleatorio_(digitos) {
  var out = '';
  while (out.length < digitos) {
    var hexa = Utilities.getUuid().replace(/-/g, '');
    for (var i = 0; i + 4 <= hexa.length && out.length < digitos; i += 4) {
      var n = parseInt(hexa.substr(i, 4), 16);
      if (n < 60000) out += String(n % 10); // descarta a faixa que causaria viés
    }
  }
  return out;
}

// ---------- cache ----------
/** Incrementa um contador com validade; devolve false se já atingiu o máximo. */
function contarEIncrementar_(chave, maximo, ttl) {
  var cache = CacheService.getScriptCache();
  var n = parseInt(cache.get(chave) || '0', 10);
  if (n >= maximo) return false;
  cache.put(chave, String(n + 1), ttl);
  return true;
}

/** Soma 1 a um contador com validade e devolve o novo valor. */
function incrementar_(chave, ttl) {
  var cache = CacheService.getScriptCache();
  var n = parseInt(cache.get(chave) || '0', 10) + 1;
  cache.put(chave, String(n), ttl);
  return n;
}

/** Guarda um objeto grande (JSON comprimido, em pedaços de até 80 mil caracteres). */
function cachePutLargo_(chave, objeto, ttl) {
  var cache = CacheService.getScriptCache();
  var gz = Utilities.gzip(Utilities.newBlob(JSON.stringify(objeto), 'application/json', 'd.json'));
  var b64 = Utilities.base64Encode(gz.getBytes());
  var TAM = 80000, partes = Math.ceil(b64.length / TAM), mapa = {};
  for (var i = 0; i < partes; i++) mapa[chave + ':' + i] = b64.substr(i * TAM, TAM);
  mapa[chave + ':n'] = String(partes);
  cache.putAll(mapa, ttl);
}

function cacheGetLargo_(chave) {
  var cache = CacheService.getScriptCache();
  var n = parseInt(cache.get(chave + ':n') || '0', 10);
  if (!n) return null;
  var chaves = [];
  for (var i = 0; i < n; i++) chaves.push(chave + ':' + i);
  var mapa = cache.getAll(chaves), b64 = '';
  for (var j = 0; j < n; j++) {
    var p = mapa[chave + ':' + j];
    if (p == null) return null; // pedaço expirou/foi removido: refaz a leitura
    b64 += p;
  }
  try {
    var bytes = Utilities.base64Decode(b64);
    var txt = Utilities.ungzip(Utilities.newBlob(bytes, 'application/x-gzip')).getDataAsString('UTF-8');
    return JSON.parse(txt);
  } catch (e) {
    return null;
  }
}

function cacheRemoverLargo_(chave) {
  var cache = CacheService.getScriptCache();
  var n = parseInt(cache.get(chave + ':n') || '0', 10);
  var chaves = [chave + ':n'];
  for (var i = 0; i < n; i++) chaves.push(chave + ':' + i);
  cache.removeAll(chaves);
}
