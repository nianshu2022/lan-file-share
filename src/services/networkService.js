'use strict';

const os = require('os');

const VIRTUAL_NAME_RE = /tun|tap|clash|sing-?box|meta|utun|wsl|vethernet|hyper-v|vmware|vbox|virtualbox|docker|tailscale|zerotier|wireguard|radmin|hamachi|loopback/i;
const WIFI_NAME_RE = /wi-?fi|wlan|无线|wireless/i;
const HOTSPOT_NAME_RE = /本地连接\*\s*\d+|local area connection\*\s*\d+|hotspot|移动热点/i;
const ETHERNET_NAME_RE = /ethernet|以太网|本地连接/i;

function getLanInterfaces(nets = os.networkInterfaces()) {
  const list = [];

  for (const [name, addrs] of Object.entries(nets)) {
    if (!Array.isArray(addrs)) continue;
    for (const info of addrs) {
      const isIPv4 = info.family === 'IPv4' || info.family === 4;
      if (!isIPv4 || info.internal) continue;
      const addr = info.address;
      if (!addr || addr.startsWith('169.254.')) continue;

      const isFakeIpRange = addr.startsWith('198.18.') || addr.startsWith('198.19.');
      const isHotspotIp = addr === '192.168.137.1';
      const isVirtual = isFakeIpRange || VIRTUAL_NAME_RE.test(name);
      const isHotspot = isHotspotIp || HOTSPOT_NAME_RE.test(name);
      const isWifi = !isVirtual && !isHotspot && WIFI_NAME_RE.test(name);
      const isEthernet = !isVirtual && !isHotspot && !isWifi && ETHERNET_NAME_RE.test(name);

      let score = 0;
      let tag = '局域网';
      if (isWifi) {
        score += 100;
        tag = 'Wi-Fi 无线网';
      } else if (isHotspot) {
        score += 95;
        tag = '电脑移动热点';
      } else if (isEthernet) {
        score += 70;
        tag = '有线以太网';
      } else if (isVirtual) {
        score -= 100;
        tag = '虚拟网卡 (代理/虚拟机)';
      }

      if (addr.startsWith('192.168.')) score += 25;
      else if (addr.startsWith('10.')) score += 15;
      else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(addr)) score += 10;

      list.push({
        name,
        address: addr,
        tag,
        isVirtual,
        isWifi,
        isHotspot,
        score
      });
    }
  }

  list.sort((a, b) => b.score - a.score);
  return list;
}

module.exports = {
  getLanInterfaces
};
