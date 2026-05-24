const rcedit = require('rcedit');
const path = require('path');

module.exports = async function(context) {
  if (context.electronPlatformName !== 'win32') return;
  const exePath = path.join(context.appOutDir, context.packager.appInfo.productFilename + '.exe');
  const iconPath = path.join(context.packager.info.projectDir, 'src', 'assets', 'icon.ico');
  
  console.log('  • Custom afterPack: manually embedding icon into ' + exePath);
  try {
    await rcedit(exePath, {
      icon: iconPath
    });
    console.log('  • Custom afterPack: icon embedded successfully!');
  } catch (err) {
    console.error('  • Custom afterPack ERROR:', err);
  }
};
