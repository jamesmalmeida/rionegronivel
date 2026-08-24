const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

// SVG Minimalista e Elegante: Ponte Metálica + Rio Marrom Claro
const createSvg = (size = 512, isTransparent = false) => {
  const bg = isTransparent 
    ? '' 
    : `<rect width="${size}" height="${size}" rx="${size * 0.22}" fill="#F8FAFC" />`;

  return `
<svg width="${size}" height="${size}" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <!-- Gradiente do Rio em Marrom Claro / Âmbar -->
    <linearGradient id="riverGradient" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#C59B6D" />
      <stop offset="50%" stop-color="#B08453" />
      <stop offset="100%" stop-color="#8F6236" />
    </linearGradient>
    
    <linearGradient id="riverBackGradient" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#D8B185" />
      <stop offset="100%" stop-color="#BF9364" />
    </linearGradient>

    <!-- Sombra suave da ponte sobre a água -->
    <filter id="bridgeShadow" x="-5%" y="-5%" width="110%" height="115%" filterUnits="userSpaceOnUse">
      <feDropShadow dx="0" dy="4" stdDeviation="4" flood-color="#000000" flood-opacity="0.12" />
    </filter>
  </defs>

  ${bg}

  <!-- ================= RIO EM MARROM CLARO ================= -->
  <!-- Camada de fundo do rio (marrom suave) -->
  <path d="M 0 310 Q 130 285 260 315 T 512 300 L 512 512 L 0 512 Z" fill="url(#riverBackGradient)" />

  <!-- Camada principal do rio (marrom médio característico) -->
  <path d="M 0 345 Q 140 325 280 355 T 512 335 L 512 512 L 0 512 Z" fill="url(#riverGradient)" />

  <!-- Linha de reflexo / ondulação simplista na água -->
  <path d="M 60 385 Q 160 375 250 390 Q 350 405 450 380" fill="none" stroke="#E2C7A7" stroke-width="5" stroke-linecap="round" opacity="0.6" />
  <path d="M 120 430 Q 230 420 330 435 Q 390 445 440 430" fill="none" stroke="#E2C7A7" stroke-width="4.5" stroke-linecap="round" opacity="0.45" />

  <!-- ================= PONTE METÁLICA SIMPLISTA ================= -->
  <g filter="url(#bridgeShadow)">
    <!-- Pilares de sustentação nas margens -->
    <rect x="76" y="270" width="28" height="90" rx="5" fill="#334155" />
    <rect x="408" y="270" width="28" height="90" rx="5" fill="#334155" />
    <rect x="70" y="262" width="40" height="12" rx="3" fill="#1E293B" />
    <rect x="402" y="262" width="40" height="12" rx="3" fill="#1E293B" />

    <!-- Pista / Deck da Ponte (Viga Principal de Apoio) -->
    <rect x="36" y="258" width="440" height="14" rx="4" fill="#0F172A" />

    <!-- Estrutura de Treliça Metálica de Aço -->
    <!-- Arco Superior Trapezoidal da Treliça -->
    <path d="M 88 260 L 160 148 L 352 148 L 424 260" 
          fill="none" 
          stroke="#1E293B" 
          stroke-width="13" 
          stroke-linecap="round" 
          stroke-linejoin="round" />

    <!-- Viga Superior Horizontal -->
    <line x1="156" y1="148" x2="356" y2="148" stroke="#0F172A" stroke-width="14" stroke-linecap="round" />

    <!-- Montantes Verticais de Aço -->
    <line x1="160" y1="148" x2="160" y2="260" stroke="#1E293B" stroke-width="11" stroke-linecap="round" />
    <line x1="224" y1="148" x2="224" y2="260" stroke="#1E293B" stroke-width="11" stroke-linecap="round" />
    <line x1="288" y1="148" x2="288" y2="260" stroke="#1E293B" stroke-width="11" stroke-linecap="round" />
    <line x1="352" y1="148" x2="352" y2="260" stroke="#1E293B" stroke-width="11" stroke-linecap="round" />

    <!-- Diagonais da Treliça (Triangulação Clássica de Aço) -->
    <line x1="88" y1="260" x2="160" y2="148" stroke="#334155" stroke-width="10" stroke-linecap="round" />
    <line x1="160" y1="260" x2="224" y2="148" stroke="#334155" stroke-width="9" stroke-linecap="round" />
    <line x1="224" y1="148" x2="288" y2="260" stroke="#334155" stroke-width="9" stroke-linecap="round" />
    <line x1="288" y1="260" x2="352" y2="148" stroke="#334155" stroke-width="9" stroke-linecap="round" />
    <line x1="352" y1="148" x2="424" y2="260" stroke="#334155" stroke-width="10" stroke-linecap="round" />
  </g>
</svg>
`;
};

async function generateAll() {
  const publicDir = path.join(__dirname, '..', 'public');
  const srcAppDir = path.join(__dirname, '..', 'src', 'app');

  const svg512 = createSvg(512, false);
  const svgBuffer512 = Buffer.from(svg512);

  console.log('Gerando icon-512.png...');
  await sharp(svgBuffer512)
    .resize(512, 512)
    .png()
    .toFile(path.join(publicDir, 'icon-512.png'));

  console.log('Gerando logo.png...');
  await sharp(svgBuffer512)
    .resize(512, 512)
    .png()
    .toFile(path.join(publicDir, 'logo.png'));

  console.log('Gerando icon-192.png...');
  await sharp(svgBuffer512)
    .resize(192, 192)
    .png()
    .toFile(path.join(publicDir, 'icon-192.png'));

  console.log('Gerando apple-touch-icon.png...');
  await sharp(svgBuffer512)
    .resize(180, 180)
    .png()
    .toFile(path.join(publicDir, 'apple-touch-icon.png'));

  console.log('Gerando favicon.png...');
  await sharp(svgBuffer512)
    .resize(64, 64)
    .png()
    .toFile(path.join(publicDir, 'favicon.png'));

  console.log('Gerando favicon.ico...');
  await sharp(svgBuffer512)
    .resize(32, 32)
    .toFormat('png')
    .toFile(path.join(srcAppDir, 'favicon.ico'));

  console.log('Todos os ícones foram gerados com sucesso!');
}

generateAll().catch(err => {
  console.error('Erro ao gerar ícones:', err);
  process.exit(1);
});
