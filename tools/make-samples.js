// Generates the illustrative coverage CSVs in data/ and the embedded copy in samples.js.
// All figures are synthetic. Run: node tools/make-samples.js
const fs = require('fs'), path = require('path');
const T = { Equities: 'Common stock', ETFs: 'Exchange-traded fund', Options: 'Listed options', Futures: 'Listed futures' };
// [exchange, MIC, region, {asset: instruments}, vendorStart, existing {asset: [start, instruments?]}]
const X = [
  ['New York Stock Exchange','XNYS','Americas',{Equities:2300},2011,{Equities:[2008]}],
  ['Nasdaq','XNAS','Americas',{Equities:3400},2011,{Equities:[2008]}],
  ['NYSE Arca','ARCX','Americas',{ETFs:1900},2011,{ETFs:[2008]}],
  ['Cboe BZX','BATS','Americas',{ETFs:600},2011,{ETFs:[2010]}],
  ['Cboe Options','XCBO','Americas',{Options:4200},2011,{Options:[2008]}],
  ['Nasdaq ISE','XISX','Americas',{Options:3000},2011,{Options:[2009]}],
  ['Nasdaq PHLX','XPHL','Americas',{Options:2800},2011,{Options:[2009]}],
  ['CME','XCME','Americas',{Futures:900,Options:600},2011,{Futures:[2008],Options:[2008]}],
  ['CBOT','XCBT','Americas',{Futures:400,Options:300},2011,{Futures:[2008],Options:[2008]}],
  ['NYMEX','XNYM','Americas',{Futures:700,Options:250},2011,{Futures:[2008],Options:[2010]}],
  ['ICE Futures US','IFUS','Americas',{Futures:300},2011,{Futures:[2008]}],
  ['Toronto Stock Exchange','XTSE','Americas',{Equities:1600,ETFs:900},2011,{Equities:[2011],ETFs:[2011]}],
  ['Montreal Exchange','XMOD','Americas',{Futures:60,Options:900},2011,{Futures:[2014],Options:[2014]}],
  ['B3','BVMF','Americas',{Equities:400,ETFs:80,Options:300,Futures:120},2011,{Equities:[2011]}],
  ['Bolsa Mexicana de Valores','XMEX','Americas',{Equities:140,ETFs:50},2011,{}],
  ['London Stock Exchange','XLON','Europe',{Equities:1900,ETFs:1500},2011,{Equities:[2009],ETFs:[2011]}],
  ['Euronext Paris','XPAR','Europe',{Equities:750,ETFs:400},2011,{Equities:[2009],ETFs:[2011]}],
  ['Euronext Amsterdam','XAMS','Europe',{Equities:150,ETFs:300},2011,{Equities:[2011],ETFs:[2011]}],
  ['Xetra','XETR','Europe',{Equities:900,ETFs:1700},2011,{Equities:[2009],ETFs:[2011]}],
  ['Eurex','XEUR','Europe',{Futures:1200,Options:2500},2011,{Futures:[2009],Options:[2011]}],
  ['SIX Swiss Exchange','XSWX','Europe',{Equities:250,ETFs:1200},2011,{Equities:[2011],ETFs:[2011]}],
  ['Borsa Italiana','XMIL','Europe',{Equities:400,ETFs:1100},2011,{Equities:[2011],ETFs:[2011]}],
  ['BME Spanish Exchanges','XMAD','Europe',{Equities:130,ETFs:60},2011,{Equities:[2011],ETFs:[2011]}],
  ['Nasdaq Stockholm','XSTO','Europe',{Equities:380,Options:400,Futures:200},2011,{Equities:[2011]}],
  ['Oslo Bors','XOSL','Europe',{Equities:230},2011,{Equities:[2011]}],
  ['ICE Futures Europe','IFEU','Europe',{Futures:800,Options:500},2011,{Futures:[2009],Options:[2011]}],
  ['Warsaw Stock Exchange','XWAR','Europe',{Equities:420,Futures:40},2011,{}],
  ['Borsa Istanbul','XIST','Middle East & Africa',{Equities:500,Futures:60},2011,{}],
  ['Johannesburg SE','XJSE','Middle East & Africa',{Equities:330,ETFs:90,Futures:150},2011,{}],
  ['Saudi Exchange','XSAU','Middle East & Africa',{Equities:230},2015,{}],
  ['Tel Aviv SE','XTAE','Middle East & Africa',{Equities:450,Options:60},2011,{}],
  ['Tokyo Stock Exchange','XTKS','Asia-Pacific',{Equities:3800,ETFs:300},2011,{Equities:[2009],ETFs:[2011]}],
  ['Osaka Exchange','XOSE','Asia-Pacific',{Futures:200,Options:1500},2011,{Futures:[2011],Options:[2015]}],
  ['Hong Kong Exchanges','XHKG','Asia-Pacific',{Equities:2600,ETFs:150,Options:900,Futures:120},2011,{Equities:[2011],ETFs:[2011],Options:[2016],Futures:[2011]}],
  ['Shanghai Stock Exchange','XSHG','Asia-Pacific',{Equities:2200,ETFs:400},2013,{Equities:[2014]}],
  ['Shenzhen Stock Exchange','XSHE','Asia-Pacific',{Equities:2800,ETFs:350},2013,{Equities:[2014]}],
  ['Korea Exchange','XKRX','Asia-Pacific',{Equities:2500,ETFs:600,Options:400,Futures:200},2011,{Equities:[2011],ETFs:[2014]}],
  ['Taiwan Stock Exchange','XTAI','Asia-Pacific',{Equities:1000,ETFs:200},2011,{Equities:[2011],ETFs:[2011]}],
  ['Taiwan Futures Exchange','XTAF','Asia-Pacific',{Futures:100,Options:300},2011,{}],
  ['National Stock Exchange of India','XNSE','Asia-Pacific',{Equities:2200,ETFs:150,Options:1800,Futures:900},2011,{Equities:[2011],Futures:[2016]}],
  ['BSE','XBOM','Asia-Pacific',{Equities:4500},2011,{Equities:[2012]}],
  ['Singapore Exchange','XSES','Asia-Pacific',{Equities:640,Futures:300},2011,{Equities:[2011],Futures:[2011]}],
  ['ASX','XASX','Asia-Pacific',{Equities:2100,ETFs:300,Options:400,Futures:100},2011,{Equities:[2011],ETFs:[2011],Futures:[2013]}],
  ['Bursa Malaysia','XKLS','Asia-Pacific',{Equities:1000},2011,{}],
  ['Stock Exchange of Thailand','XBKK','Asia-Pacific',{Equities:800},2011,{}],
  ['Indonesia Stock Exchange','XIDX','Asia-Pacific',{Equities:900},2011,{}],
  ['NZX','XNZE','Asia-Pacific',{Equities:180},2011,{Equities:[2011]}],
];
// Feeds the firm holds that the vendor does not offer.
const EXISTING_ONLY = [
  ['Cboe Futures Exchange','XCBF','Americas','Futures',2008,2025,80],
  ['Wiener Börse','XWBO','Europe','Equities',2011,2022,250],
];
const H = 'exchange,mic,region,asset_class,instrument_type,start_year,end_year,instruments';
const q = s => /[,"]/.test(s) ? `"${s.replace(/"/g,'""')}"` : s;
const ven = [H], ex = [H];
for (const [name, mic, reg, assets, vs, have] of X) {
  for (const [a, n] of Object.entries(assets)) {
    ven.push([q(name), mic, reg, a, T[a], vs, 2025, n].join(','));
    if (have[a]) ex.push([q(name), mic, reg, a, T[a], have[a][0], 2025, have[a][1] || n].join(','));
  }
}
for (const [name, mic, reg, a, s, e, n] of EXISTING_ONLY) ex.push([q(name), mic, reg, a, T[a], s, e, n].join(','));
const root = path.join(__dirname, '..');
fs.writeFileSync(path.join(root, 'data/vendor_coverage.csv'), ven.join('\n') + '\n');
fs.writeFileSync(path.join(root, 'data/existing_coverage.csv'), ex.join('\n') + '\n');
const pit = fs.readFileSync(path.join(root, 'data/vendor_pit_history.csv'), 'utf8');
fs.writeFileSync(path.join(root, 'samples.js'),
  '// Generated by tools/make-samples.js from data/*.csv. Synthetic, illustrative data.\n' +
  'window.DIQ_SAMPLES = ' + JSON.stringify({ existing: ex.join('\n') + '\n', vendor: ven.join('\n') + '\n', pit }, null, 1) + ';\n');
console.log('vendor rows', ven.length - 1, 'existing rows', ex.length - 1);
