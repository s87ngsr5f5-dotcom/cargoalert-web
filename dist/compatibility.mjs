export function connectionHelp({secure,bluetooth,userAgent='',platform='',touchPoints=0}) {
  const ios=/iPhone|iPad|iPod/.test(userAgent)||(platform==='MacIntel'&&touchPoints>1);
  if(!secure)return {iphoneHelp:false,text:'請使用 HTTPS 網址，才能開啟藍牙連接。'};
  if(bluetooth)return {iphoneHelp:false,text:'開啟藍牙，選擇 CargoAlert。'};
  if(ios)return {iphoneHelp:true,text:'此瀏覽器不支援藍牙。請改用 Bluefy 或裝置熱點。'};
  return {iphoneHelp:false,text:'此瀏覽器不支援 Web Bluetooth。Android／電腦請用支援藍牙的 Chrome／Edge；iPhone 請在 Bluefy 開啟本站。'};
}
