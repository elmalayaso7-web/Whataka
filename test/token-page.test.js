'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.join(__dirname, '..');
const leer = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

const pagina = leer('token.html');
const indice = leer('index.html');
const app = leer('app.js');
const server = leer('server.js');

const DIRECCION = /0xe3664ce4a9e2919c830e626c4d090cb6ef4ab130/i;

test('la página del token está en español y publica la dirección oficial', () => {
  assert.match(pagina, /<html lang="es">/);
  assert.match(pagina, DIRECCION);
  assert.match(pagina, /137/);
  assert.match(pagina, /WTK/);
  assert.match(pagina, /18/);
});

test('la página del token avisa de que es la única dirección válida', () => {
  assert.match(pagina, /única/i);
  assert.match(pagina, /clon/i);
});

test('la página del token no depende de nada externo', () => {
  // Se abre dentro de navegadores de cartera, a veces sin red: todo va dentro.
  assert.doesNotMatch(pagina, /<script[^>]+src=/i);
  assert.doesNotMatch(pagina, /<link[^>]+href="https?:/i);
  assert.doesNotMatch(pagina, /cdn\./i);
});

test('la página del token explica el aviso de la cartera en vez de prometer que no sale', () => {
  assert.match(pagina, /triángulo amarillo/i);
  assert.match(pagina, /no cotiza en ningún mercado/i);
});

test('la app ofrece añadir WTK a la cartera con nombre, símbolo y logo', () => {
  assert.match(indice, /id="btn-anadir-wtk"/);
  assert.match(app, /wallet_watchAsset/);
  assert.match(app, /symbol: 'wtk'/);
  assert.match(app, /decimals: 18/);
  assert.match(app, /assets\/token\/logo\.png/);
  assert.ok(
    fs.existsSync(path.join(raiz, 'assets', 'token', 'logo.png')),
    'falta el logo que se le pasa a la cartera',
  );
});

test('la pestaña de minería avisa del triángulo y enlaza a la página del token', () => {
  assert.match(indice, /id="aviso-verificacion"/);
  assert.match(indice, /href="token\.html"/);
});

test('el relé sirve la página del token y los assets', () => {
  assert.match(server, /'\/token\.html'/);
  assert.match(server, /'\/assets\/'/);
});

test('el manual explica cómo verlo en la cartera y el aviso de MetaMask', () => {
  const manual = leer('manual.html');
  assert.match(manual, /Añadir WTK a la cartera/);
  assert.match(manual, /triángulo amarillo/i);
  assert.match(manual, /href="token\.html"/);
});

test('los logos están en el formato que piden los exploradores', () => {
  const png = fs.readFileSync(path.join(raiz, 'assets', 'token', 'logo-64.png'));
  assert.equal(png.toString('latin1', 1, 4), 'PNG');
  assert.deepEqual([...png.subarray(16, 24)], [0, 0, 0, 64, 0, 0, 0, 64]);
  const svg = leer('assets/token/logo-32.svg');
  assert.match(svg, /width="32" height="32"/);
  assert.match(svg, /viewBox="0 0 256 256"/);
});

test('el paquete de envío nombra los formularios y no promete el triángulo', () => {
  const guia = leer('docs/PUBLICAR-TOKEN.md');
  assert.match(guia, /polygonscan\.com\/verifyaddress/);
  assert.match(guia, /polygonscan\.com\/tokenupdate/);
  assert.match(guia, /partner\.coingecko\.com\/request-form/);
  assert.match(guia, /hola@whataka\.vip/);
  assert.match(guia, /no prometer que el triángulo desaparece/i);
});

test('la guía dice que la firma va con el creador, no con el dueño', () => {
  const guia = leer('docs/PUBLICAR-TOKEN.md');
  assert.match(guia, /0x9e62361d0afb3be451705c1786708382f2b18fe2/);
  assert.match(guia, /firmar con la dirección que \*\*desplegó\*\* el contrato/);
  assert.match(guia, /la web no cuenta como red/i);
});

test('el mensaje de soporte lleva las pruebas on-chain, no promesas', () => {
  const guia = leer('docs/PUBLICAR-TOKEN.md');
  assert.match(guia, /0xadd4c1e377dc77bf8bfb66beea28c2c8bef8d2254a99dd56f787dea21b20ca82/);
  assert.match(guia, /0xedb5519b9e24467ea2e75736058ff3c4ff0e2dcb9061990915ae6ef83a7fb397/);
  assert.match(guia, /polygonscan\.com\/verifiedSignatures/);
  assert.match(guia, /no mandar la clave privada/i);
  assert.match(guia, /owner\/creator of the address/);
  assert.match(guia, /Message Signature Verified/);
});
