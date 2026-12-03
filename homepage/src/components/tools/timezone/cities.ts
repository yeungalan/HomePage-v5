/**
 * Cities the time zone converter knows by name, in English, Hong Kong
 * Chinese and Japanese, with their IANA zone and country (whose name comes
 * from Intl.DisplayNames). Any other IANA zone can still be found by the city
 * in its name ("Europe/Vilnius"). Roughly in order of how often people look
 * for them, which breaks ties in search.
 */

export interface City {
  id: string
  zone: string
  /** ISO 3166 country or territory code. */
  country: string
  en: string
  zh: string
  ja: string
  /** Other names people type (lower case). */
  aliases?: string[]
}

type Row = [id: string, zone: string, country: string, en: string, zh: string, ja: string, aliases?: string[]]

const ROWS: Row[] = [
  ['hong-kong', 'Asia/Hong_Kong', 'HK', 'Hong Kong', '香港', '香港', ['hk', 'hkg']],
  ['tokyo', 'Asia/Tokyo', 'JP', 'Tokyo', '東京', '東京', ['tyo']],
  ['london', 'Europe/London', 'GB', 'London', '倫敦', 'ロンドン', ['uk', 'england']],
  ['new-york', 'America/New_York', 'US', 'New York', '紐約', 'ニューヨーク', ['nyc', 'ny']],
  ['los-angeles', 'America/Los_Angeles', 'US', 'Los Angeles', '洛杉磯', 'ロサンゼルス', ['la']],
  ['san-francisco', 'America/Los_Angeles', 'US', 'San Francisco', '三藩市', 'サンフランシスコ', ['sf', 'bay area', 'silicon valley', '舊金山']],
  ['seattle', 'America/Los_Angeles', 'US', 'Seattle', '西雅圖', 'シアトル'],
  ['osaka', 'Asia/Tokyo', 'JP', 'Osaka', '大阪', '大阪'],
  ['singapore', 'Asia/Singapore', 'SG', 'Singapore', '新加坡', 'シンガポール', ['sg']],
  ['taipei', 'Asia/Taipei', 'TW', 'Taipei', '台北', '台北', ['taiwan', '臺北']],
  ['beijing', 'Asia/Shanghai', 'CN', 'Beijing', '北京', '北京', ['peking']],
  ['shanghai', 'Asia/Shanghai', 'CN', 'Shanghai', '上海', '上海'],
  ['shenzhen', 'Asia/Shanghai', 'CN', 'Shenzhen', '深圳', '深セン', ['深圳']],
  ['guangzhou', 'Asia/Shanghai', 'CN', 'Guangzhou', '廣州', '広州', ['canton', '广州']],
  ['macau', 'Asia/Macau', 'MO', 'Macau', '澳門', 'マカオ', ['macao']],
  ['seoul', 'Asia/Seoul', 'KR', 'Seoul', '首爾', 'ソウル', ['korea']],
  ['sydney', 'Australia/Sydney', 'AU', 'Sydney', '悉尼', 'シドニー'],
  ['paris', 'Europe/Paris', 'FR', 'Paris', '巴黎', 'パリ'],
  ['berlin', 'Europe/Berlin', 'DE', 'Berlin', '柏林', 'ベルリン'],
  ['vancouver', 'America/Vancouver', 'CA', 'Vancouver', '溫哥華', 'バンクーバー'],
  ['toronto', 'America/Toronto', 'CA', 'Toronto', '多倫多', 'トロント'],
  ['chicago', 'America/Chicago', 'US', 'Chicago', '芝加哥', 'シカゴ'],
  ['bangkok', 'Asia/Bangkok', 'TH', 'Bangkok', '曼谷', 'バンコク'],
  ['dubai', 'Asia/Dubai', 'AE', 'Dubai', '杜拜', 'ドバイ'],
  ['delhi', 'Asia/Kolkata', 'IN', 'New Delhi', '新德里', 'ニューデリー', ['delhi', 'india']],
  ['mumbai', 'Asia/Kolkata', 'IN', 'Mumbai', '孟買', 'ムンバイ', ['bombay']],
  ['bengaluru', 'Asia/Kolkata', 'IN', 'Bengaluru', '班加羅爾', 'ベンガルール', ['bangalore']],
  ['melbourne', 'Australia/Melbourne', 'AU', 'Melbourne', '墨爾本', 'メルボルン'],
  ['kyoto', 'Asia/Tokyo', 'JP', 'Kyoto', '京都', '京都'],
  ['nagoya', 'Asia/Tokyo', 'JP', 'Nagoya', '名古屋', '名古屋'],
  ['fukuoka', 'Asia/Tokyo', 'JP', 'Fukuoka', '福岡', '福岡'],
  ['sapporo', 'Asia/Tokyo', 'JP', 'Sapporo', '札幌', '札幌'],
  ['naha', 'Asia/Tokyo', 'JP', 'Naha (Okinawa)', '那霸（沖繩）', '那覇（沖縄）', ['okinawa', '沖繩', '沖縄']],
  ['kaohsiung', 'Asia/Taipei', 'TW', 'Kaohsiung', '高雄', '高雄'],
  ['chengdu', 'Asia/Shanghai', 'CN', 'Chengdu', '成都', '成都'],
  ['busan', 'Asia/Seoul', 'KR', 'Busan', '釜山', '釜山', ['pusan']],
  ['kuala-lumpur', 'Asia/Kuala_Lumpur', 'MY', 'Kuala Lumpur', '吉隆坡', 'クアラルンプール', ['kl', 'malaysia']],
  ['manila', 'Asia/Manila', 'PH', 'Manila', '馬尼拉', 'マニラ', ['philippines']],
  ['jakarta', 'Asia/Jakarta', 'ID', 'Jakarta', '雅加達', 'ジャカルタ'],
  ['bali', 'Asia/Makassar', 'ID', 'Bali (Denpasar)', '峇里（登巴薩）', 'バリ島（デンパサール）', ['denpasar', '巴厘']],
  ['hanoi', 'Asia/Ho_Chi_Minh', 'VN', 'Hanoi', '河內', 'ハノイ', ['vietnam']],
  ['ho-chi-minh', 'Asia/Ho_Chi_Minh', 'VN', 'Ho Chi Minh City', '胡志明市', 'ホーチミン', ['saigon', 'hcmc']],
  ['phnom-penh', 'Asia/Phnom_Penh', 'KH', 'Phnom Penh', '金邊', 'プノンペン'],
  ['yangon', 'Asia/Yangon', 'MM', 'Yangon', '仰光', 'ヤンゴン', ['rangoon']],
  ['kathmandu', 'Asia/Kathmandu', 'NP', 'Kathmandu', '加德滿都', 'カトマンズ', ['nepal']],
  ['dhaka', 'Asia/Dhaka', 'BD', 'Dhaka', '達卡', 'ダッカ'],
  ['colombo', 'Asia/Colombo', 'LK', 'Colombo', '科倫坡', 'コロンボ'],
  ['karachi', 'Asia/Karachi', 'PK', 'Karachi', '卡拉奇', 'カラチ'],
  ['tashkent', 'Asia/Tashkent', 'UZ', 'Tashkent', '塔什干', 'タシケント'],
  ['almaty', 'Asia/Almaty', 'KZ', 'Almaty', '阿拉木圖', 'アルマトイ'],
  ['ulaanbaatar', 'Asia/Ulaanbaatar', 'MN', 'Ulaanbaatar', '烏蘭巴托', 'ウランバートル'],
  ['vladivostok', 'Asia/Vladivostok', 'RU', 'Vladivostok', '海參崴', 'ウラジオストク'],
  ['brisbane', 'Australia/Brisbane', 'AU', 'Brisbane', '布里斯本', 'ブリスベン'],
  ['perth', 'Australia/Perth', 'AU', 'Perth', '珀斯', 'パース'],
  ['adelaide', 'Australia/Adelaide', 'AU', 'Adelaide', '阿德萊德', 'アデレード'],
  ['darwin', 'Australia/Darwin', 'AU', 'Darwin', '達爾文', 'ダーウィン'],
  ['auckland', 'Pacific/Auckland', 'NZ', 'Auckland', '奧克蘭', 'オークランド', ['new zealand']],
  ['wellington', 'Pacific/Auckland', 'NZ', 'Wellington', '威靈頓', 'ウェリントン'],
  ['guam', 'Pacific/Guam', 'GU', 'Guam', '關島', 'グアム'],
  ['suva', 'Pacific/Fiji', 'FJ', 'Suva (Fiji)', '蘇瓦（斐濟）', 'スバ（フィジー）', ['fiji']],
  ['honolulu', 'Pacific/Honolulu', 'US', 'Honolulu', '檀香山', 'ホノルル', ['hawaii']],
  ['doha', 'Asia/Qatar', 'QA', 'Doha', '多哈', 'ドーハ', ['qatar']],
  ['abu-dhabi', 'Asia/Dubai', 'AE', 'Abu Dhabi', '阿布扎比', 'アブダビ'],
  ['riyadh', 'Asia/Riyadh', 'SA', 'Riyadh', '利雅得', 'リヤド'],
  ['tehran', 'Asia/Tehran', 'IR', 'Tehran', '德黑蘭', 'テヘラン', ['iran']],
  ['jerusalem', 'Asia/Jerusalem', 'IL', 'Jerusalem', '耶路撒冷', 'エルサレム', ['tel aviv', 'israel']],
  ['istanbul', 'Europe/Istanbul', 'TR', 'Istanbul', '伊斯坦堡', 'イスタンブール', ['turkey']],
  ['manchester', 'Europe/London', 'GB', 'Manchester', '曼徹斯特', 'マンチェスター'],
  ['edinburgh', 'Europe/London', 'GB', 'Edinburgh', '愛丁堡', 'エディンバラ', ['scotland']],
  ['dublin', 'Europe/Dublin', 'IE', 'Dublin', '都柏林', 'ダブリン', ['ireland']],
  ['lisbon', 'Europe/Lisbon', 'PT', 'Lisbon', '里斯本', 'リスボン', ['portugal']],
  ['madrid', 'Europe/Madrid', 'ES', 'Madrid', '馬德里', 'マドリード', ['spain']],
  ['barcelona', 'Europe/Madrid', 'ES', 'Barcelona', '巴塞隆拿', 'バルセロナ'],
  ['brussels', 'Europe/Brussels', 'BE', 'Brussels', '布魯塞爾', 'ブリュッセル', ['belgium']],
  ['amsterdam', 'Europe/Amsterdam', 'NL', 'Amsterdam', '阿姆斯特丹', 'アムステルダム', ['netherlands', 'holland']],
  ['munich', 'Europe/Berlin', 'DE', 'Munich', '慕尼黑', 'ミュンヘン', ['münchen']],
  ['frankfurt', 'Europe/Berlin', 'DE', 'Frankfurt', '法蘭克福', 'フランクフルト'],
  ['zurich', 'Europe/Zurich', 'CH', 'Zurich', '蘇黎世', 'チューリッヒ', ['zürich', 'switzerland']],
  ['geneva', 'Europe/Zurich', 'CH', 'Geneva', '日內瓦', 'ジュネーブ'],
  ['rome', 'Europe/Rome', 'IT', 'Rome', '羅馬', 'ローマ', ['italy']],
  ['milan', 'Europe/Rome', 'IT', 'Milan', '米蘭', 'ミラノ'],
  ['vienna', 'Europe/Vienna', 'AT', 'Vienna', '維也納', 'ウィーン', ['austria']],
  ['prague', 'Europe/Prague', 'CZ', 'Prague', '布拉格', 'プラハ'],
  ['warsaw', 'Europe/Warsaw', 'PL', 'Warsaw', '華沙', 'ワルシャワ', ['poland']],
  ['budapest', 'Europe/Budapest', 'HU', 'Budapest', '布達佩斯', 'ブダペスト'],
  ['copenhagen', 'Europe/Copenhagen', 'DK', 'Copenhagen', '哥本哈根', 'コペンハーゲン', ['denmark']],
  ['stockholm', 'Europe/Stockholm', 'SE', 'Stockholm', '斯德哥爾摩', 'ストックホルム', ['sweden']],
  ['oslo', 'Europe/Oslo', 'NO', 'Oslo', '奧斯陸', 'オスロ', ['norway']],
  ['helsinki', 'Europe/Helsinki', 'FI', 'Helsinki', '赫爾辛基', 'ヘルシンキ', ['finland']],
  ['athens', 'Europe/Athens', 'GR', 'Athens', '雅典', 'アテネ', ['greece']],
  ['bucharest', 'Europe/Bucharest', 'RO', 'Bucharest', '布加勒斯特', 'ブカレスト'],
  ['kyiv', 'Europe/Kyiv', 'UA', 'Kyiv', '基輔', 'キーウ', ['kiev', 'ukraine']],
  ['moscow', 'Europe/Moscow', 'RU', 'Moscow', '莫斯科', 'モスクワ', ['russia']],
  ['reykjavik', 'Atlantic/Reykjavik', 'IS', 'Reykjavík', '雷克雅未克', 'レイキャビク', ['reykjavik', 'iceland']],
  ['cairo', 'Africa/Cairo', 'EG', 'Cairo', '開羅', 'カイロ', ['egypt']],
  ['johannesburg', 'Africa/Johannesburg', 'ZA', 'Johannesburg', '約翰內斯堡', 'ヨハネスブルグ', ['south africa']],
  ['cape-town', 'Africa/Johannesburg', 'ZA', 'Cape Town', '開普敦', 'ケープタウン'],
  ['lagos', 'Africa/Lagos', 'NG', 'Lagos', '拉各斯', 'ラゴス', ['nigeria']],
  ['nairobi', 'Africa/Nairobi', 'KE', 'Nairobi', '內羅畢', 'ナイロビ', ['kenya']],
  ['casablanca', 'Africa/Casablanca', 'MA', 'Casablanca', '卡薩布蘭卡', 'カサブランカ', ['morocco']],
  ['addis-ababa', 'Africa/Addis_Ababa', 'ET', 'Addis Ababa', '亞的斯亞貝巴', 'アディスアベバ', ['ethiopia']],
  ['washington', 'America/New_York', 'US', 'Washington, D.C.', '華盛頓', 'ワシントンD.C.', ['dc', 'washington dc']],
  ['boston', 'America/New_York', 'US', 'Boston', '波士頓', 'ボストン'],
  ['miami', 'America/New_York', 'US', 'Miami', '邁亞密', 'マイアミ'],
  ['atlanta', 'America/New_York', 'US', 'Atlanta', '亞特蘭大', 'アトランタ'],
  ['montreal', 'America/Toronto', 'CA', 'Montreal', '滿地可', 'モントリオール', ['montréal']],
  ['dallas', 'America/Chicago', 'US', 'Dallas', '達拉斯', 'ダラス'],
  ['houston', 'America/Chicago', 'US', 'Houston', '侯斯頓', 'ヒューストン'],
  ['mexico-city', 'America/Mexico_City', 'MX', 'Mexico City', '墨西哥城', 'メキシコシティ', ['mexico']],
  ['denver', 'America/Denver', 'US', 'Denver', '丹佛', 'デンバー'],
  ['phoenix', 'America/Phoenix', 'US', 'Phoenix', '鳳凰城', 'フェニックス', ['arizona']],
  ['calgary', 'America/Edmonton', 'CA', 'Calgary', '卡加利', 'カルガリー'],
  ['las-vegas', 'America/Los_Angeles', 'US', 'Las Vegas', '拉斯維加斯', 'ラスベガス', ['vegas']],
  ['anchorage', 'America/Anchorage', 'US', 'Anchorage', '安克雷奇', 'アンカレッジ', ['alaska']],
  ['halifax', 'America/Halifax', 'CA', 'Halifax', '哈利法克斯', 'ハリファックス'],
  ['st-johns', 'America/St_Johns', 'CA', "St. John's", '聖約翰斯', 'セントジョンズ', ['newfoundland']],
  ['bogota', 'America/Bogota', 'CO', 'Bogotá', '波哥大', 'ボゴタ', ['bogota', 'colombia']],
  ['lima', 'America/Lima', 'PE', 'Lima', '利馬', 'リマ', ['peru']],
  ['santiago', 'America/Santiago', 'CL', 'Santiago', '聖地牙哥', 'サンティアゴ', ['chile']],
  ['buenos-aires', 'America/Argentina/Buenos_Aires', 'AR', 'Buenos Aires', '布宜諾斯艾利斯', 'ブエノスアイレス', ['argentina']],
  ['sao-paulo', 'America/Sao_Paulo', 'BR', 'São Paulo', '聖保羅', 'サンパウロ', ['sao paulo', 'brazil']],
  ['rio', 'America/Sao_Paulo', 'BR', 'Rio de Janeiro', '里約熱內盧', 'リオデジャネイロ', ['rio']],
  ['caracas', 'America/Caracas', 'VE', 'Caracas', '加拉加斯', 'カラカス'],
  ['havana', 'America/Havana', 'CU', 'Havana', '夏灣拿', 'ハバナ', ['cuba']],
]

export const CITIES: City[] = ROWS.map(([id, zone, country, en, zh, ja, aliases]) => ({ id, zone, country, en, zh, ja, aliases }))

const BY_ID = new Map(CITIES.map((city) => [city.id, city]))

export const getCity = (id: string | undefined) => (id ? BY_ID.get(id) : undefined)

/** The city's name in the page's language. */
export const cityName = (city: City, locale: string) => (locale.startsWith('zh') ? city.zh : locale.startsWith('ja') ? city.ja : city.en)

/**
 * The city named after an IANA zone ("Asia/Tokyo" → Tokyo), so a bare zone
 * can show a translated name.
 */
export const zoneNamesake = (zone: string) => {
  const name = zone.split('/').pop()!.replace(/_/g, ' ')
  return CITIES.find((city) => city.zone === zone && city.en === name)
}
