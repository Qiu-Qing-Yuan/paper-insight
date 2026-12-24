// 访客从哪来。在线版读 Vercel 附在请求上的国家和地区；本机没有这项信息，按浏览器时区推测国家。
// 坐标取整到 1 度（大约 100 公里），只够在地球上点亮一个大概的位置。

/** 时区 → [国家, 纬度, 经度] */
const ZONES = {
  'Asia/Shanghai': ['CN', 34, 110], 'Asia/Urumqi': ['CN', 44, 88], 'Asia/Chongqing': ['CN', 30, 107], 'Asia/Hong_Kong': ['HK', 22, 114], 'Asia/Macau': ['MO', 22, 114], 'Asia/Taipei': ['TW', 24, 121],
  'Asia/Tokyo': ['JP', 36, 139], 'Asia/Seoul': ['KR', 37, 127], 'Asia/Singapore': ['SG', 1, 104], 'Asia/Kuala_Lumpur': ['MY', 3, 102], 'Asia/Bangkok': ['TH', 14, 101], 'Asia/Ho_Chi_Minh': ['VN', 11, 107], 'Asia/Saigon': ['VN', 11, 107], 'Asia/Jakarta': ['ID', -6, 107], 'Asia/Manila': ['PH', 15, 121],
  'Asia/Kolkata': ['IN', 21, 78], 'Asia/Calcutta': ['IN', 21, 78], 'Asia/Dhaka': ['BD', 24, 90], 'Asia/Karachi': ['PK', 27, 67], 'Asia/Colombo': ['LK', 7, 80], 'Asia/Kathmandu': ['NP', 28, 85], 'Asia/Dubai': ['AE', 25, 55], 'Asia/Riyadh': ['SA', 25, 46], 'Asia/Tehran': ['IR', 35, 51], 'Asia/Jerusalem': ['IL', 32, 35], 'Asia/Almaty': ['KZ', 43, 77], 'Asia/Tashkent': ['UZ', 41, 69],
  'Europe/Istanbul': ['TR', 40, 31], 'Europe/Moscow': ['RU', 56, 38], 'Europe/Kiev': ['UA', 50, 31], 'Europe/Kyiv': ['UA', 50, 31], 'Europe/London': ['GB', 52, 0], 'Europe/Dublin': ['IE', 53, -6], 'Europe/Paris': ['FR', 48, 2], 'Europe/Berlin': ['DE', 51, 11], 'Europe/Madrid': ['ES', 40, -4], 'Europe/Rome': ['IT', 42, 12], 'Europe/Amsterdam': ['NL', 52, 5], 'Europe/Brussels': ['BE', 51, 4], 'Europe/Zurich': ['CH', 47, 8], 'Europe/Vienna': ['AT', 48, 16], 'Europe/Stockholm': ['SE', 59, 18], 'Europe/Oslo': ['NO', 60, 11], 'Europe/Copenhagen': ['DK', 56, 12], 'Europe/Helsinki': ['FI', 60, 25], 'Europe/Warsaw': ['PL', 52, 21], 'Europe/Prague': ['CZ', 50, 14], 'Europe/Budapest': ['HU', 47, 19], 'Europe/Bucharest': ['RO', 44, 26], 'Europe/Athens': ['GR', 38, 24], 'Europe/Lisbon': ['PT', 39, -9],
  'America/New_York': ['US', 41, -75], 'America/Detroit': ['US', 42, -83], 'America/Chicago': ['US', 41, -88], 'America/Denver': ['US', 40, -105], 'America/Phoenix': ['US', 33, -112], 'America/Los_Angeles': ['US', 37, -121], 'America/Toronto': ['CA', 44, -79], 'America/Vancouver': ['CA', 49, -123], 'America/Edmonton': ['CA', 53, -114], 'America/Mexico_City': ['MX', 19, -99], 'America/Sao_Paulo': ['BR', -23, -47], 'America/Argentina/Buenos_Aires': ['AR', -35, -58], 'America/Buenos_Aires': ['AR', -35, -58], 'America/Santiago': ['CL', -33, -71], 'America/Bogota': ['CO', 5, -74], 'America/Lima': ['PE', -12, -77],
  'Africa/Cairo': ['EG', 30, 31], 'Africa/Lagos': ['NG', 7, 4], 'Africa/Nairobi': ['KE', -1, 37], 'Africa/Johannesburg': ['ZA', -26, 28], 'Africa/Casablanca': ['MA', 33, -7], 'Africa/Addis_Ababa': ['ET', 9, 39],
  'Australia/Sydney': ['AU', -34, 151], 'Australia/Melbourne': ['AU', -38, 145], 'Australia/Brisbane': ['AU', -27, 153], 'Australia/Perth': ['AU', -32, 116], 'Pacific/Auckland': ['NZ', -37, 175],
};
/** 中国省级行政区代码（ISO 3166-2） */
const PROVINCES = { BJ: '北京', TJ: '天津', HE: '河北', SX: '山西', NM: '内蒙古', LN: '辽宁', JL: '吉林', HL: '黑龙江', SH: '上海', JS: '江苏', ZJ: '浙江', AH: '安徽', FJ: '福建', JX: '江西', SD: '山东', HA: '河南', HB: '湖北', HN: '湖南', GD: '广东', GX: '广西', HI: '海南', CQ: '重庆', SC: '四川', GZ: '贵州', YN: '云南', XZ: '西藏', SN: '陕西', GS: '甘肃', QH: '青海', NX: '宁夏', XJ: '新疆' };

function place({ headers }, tz) {
  const cc = String(headers['x-vercel-ip-country'] || '').toUpperCase();
  if (/^[A-Z]{2}$/.test(cc)) {
    const lat = Math.round(Number(headers['x-vercel-ip-latitude'])), lon = Math.round(Number(headers['x-vercel-ip-longitude']));
    return { cc, area: cc === 'CN' ? PROVINCES[headers['x-vercel-ip-country-region']] : undefined, at: Number.isFinite(lat) && Number.isFinite(lon) && headers['x-vercel-ip-latitude'] ? [lat, lon] : undefined };
  }
  const z = ZONES[tz];
  return z ? { cc: z[0], at: [z[1], z[2]], guess: 1 } : {};
}

module.exports = { place };
