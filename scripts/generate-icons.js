const sharp = require('sharp');
const path = require('path');

const sourceImage = path.join(__dirname, '..', 'public', 'logo.png');
const publicDir = path.join(__dirname, '..', 'public');
const srcAppDir = path.join(__dirname, '..', 'src', 'app');

async function generateAll() {
  console.log('Gerando ícones a partir do logo oficial (Opção C)...');

  await sharp(sourceImage)
    .resize(512, 512, { fit: 'cover' })
    .png()
    .toFile(path.join(publicDir, 'icon-512.png'));

  await sharp(sourceImage)
    .resize(192, 192, { fit: 'cover' })
    .png()
    .toFile(path.join(publicDir, 'icon-192.png'));

  await sharp(sourceImage)
    .resize(180, 180, { fit: 'cover' })
    .png()
    .toFile(path.join(publicDir, 'apple-touch-icon.png'));

  await sharp(sourceImage)
    .resize(64, 64, { fit: 'cover' })
    .png()
    .toFile(path.join(publicDir, 'favicon.png'));

  await sharp(sourceImage)
    .resize(32, 32, { fit: 'cover' })
    .png()
    .toFile(path.join(srcAppDir, 'favicon.ico'));

  console.log('Todos os ícones foram gerados com sucesso!');
}

generateAll().catch(err => {
  console.error('Erro ao gerar ícones:', err);
  process.exit(1);
});
