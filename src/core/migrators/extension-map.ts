/**
 * Curated mapping from Microsoft Edge Add-ons Store Extension IDs
 * to their official Google Chrome Web Store (CWS) Extension IDs.
 */
export const EDGE_TO_CHROME_EXTENSION_MAP: Record<string, { chromeId: string; label: string }> = {
  // Ad blockers & privacy
  odfafepnkmbhccpbejgmiehpchacaeak: { chromeId: 'cjpalhdlnbpafiamejdnhcphjbkeiagm', label: 'uBlock Origin' },
  pdffkfellgipmhklpdmokmckkkfcopbh: { chromeId: 'bgnkhhnnamicmpeenaelnjfhikgbkllg', label: 'AdGuard AdBlocker' },
  gmgoamodcdcjnbaobigkjelfplakmdhh: { chromeId: 'cfhdojbkjhnklbpkdaibdccddilifddb', label: 'Adblock Plus' },
  ndcileolkflehcjpmjnfbnaibdcgglog: { chromeId: 'gighmmpiobklfepjocnamgkkbiglidom', label: 'AdBlock' },
  lcgddmgmcjifphmclgfhnhojpfbmbkgc: { chromeId: 'pkehgijcmpdhfbdbbnkijodmdjhbjlgp', label: 'Privacy Badger' },

  // Password managers
  jbkfoedolllekgbhcbcoahefnbanhhlh: { chromeId: 'nngceckbapebfimnlniiiahkandclblb', label: 'Bitwarden' },
  dppgmdbiimibapkepcbdbmkaabgiofem: { chromeId: 'aeblfdkhhhdcdjpifhhbdiojplfjncoa', label: '1Password' },
  bbcinlkgjjkejfdpemiealijmmooekmp: { chromeId: 'hdokiejnpimakedhajhdlcegeplioahd', label: 'LastPass' },
  gejbfgajfhljjjlnbdlfmlhhijjphlpl: { chromeId: 'fdjamakpfbbddfjaooikfcpapjohcfmg', label: 'Dashlane' },

  // Userscripts & Styling
  iikmkjmpaadaobahmlepeloendndfphd: { chromeId: 'dhdgffkkebhmkfjojejmpbldmpobfkfo', label: 'Tampermonkey' },
  eeagobfjdenkkddmbclomhiblgggliao: { chromeId: 'jinjaccalgkegednnccohejagnlnfdag', label: 'Violentmonkey' },
  oimompecagnajdejgnnjijobebaeigek: { chromeId: 'clngdbkpkpeebahjckkjfobafhncgmne', label: 'Stylus' },
  ifoakfbpdcdoeenechcleahebpibofpc: { chromeId: 'eimadpbcbfnmbkopoojfekhnkhdbieeh', label: 'Dark Reader' },

  // Translation & Productivity
  amkbmndfnliijdhojkpoglbnaaahippg: { chromeId: 'bpoadfkcbjbfhfodiogcnhhhpibjhbnh', label: 'Immersive Translate (沉浸式翻译)' },
  cnlefmmeadmemmdciolhbnfeacpdfbkd: { chromeId: 'aapbdbdomjkkjkaonfhkkikfgjllcleb', label: 'Google Translate' },
  fjkmabmdepjfammlpliljpnbhleegehm: { chromeId: 'cofdbpoegempjloogbagkncekinflcnj', label: 'DeepL Translate' },
  cnjifjpddelmedmihgijeibhnjfabmlf: { chromeId: 'kbfnbcaeplbcioakkpcpgfkobkghlhen', label: 'Grammarly' },
  hoimpamkkoehapgenciaoajfkfkpgfop: { chromeId: 'chphlpgkkbolifaimnlloiipkdnihall', label: 'OneTab' },
  mjhigpcgickpeakpjineiidhhhankoic: { chromeId: 'dbepggeogbaibhgnhhndojpepiihcmeb', label: 'Vimium' },
  afihfgfghghippakidgnjrkobhgiadjl: { chromeId: 'knheggckgoiihginacbkhaalnibhilkk', label: 'Notion Web Clipper' },
  jllpkdkcdjndhggodimiphkghogcpida: { chromeId: 'laookkfknpbbblfpciffpaejjkokdgca', label: 'Momentum' },
  fnjhmkhhmkbjkkabndcnnogagogbneec: { chromeId: 'nkbihfbeogaeaoehlefnkodbefgpgknn', label: 'MetaMask' },

  // Developer tools & Proxy
  gpphkfbcpidddadnkolkpfckpihlkkil: { chromeId: 'fmkadmapgofadopljbjfkapdkoienihi', label: 'React Developer Tools' },
  olofadcdnkkjdfgjcmjaadnlehnnihnl: { chromeId: 'nhdogjmejiglipccpnnnanhbledajbpd', label: 'Vue.js devtools' },
  nnkgneoiohoecpdiaponcejilbhhikei: { chromeId: 'lmhkpmbekcpmknklioeibfkpmmfibljd', label: 'Redux DevTools' },
  mchjnmdbdlkdbfliogedbnpnanfjnkle: { chromeId: 'gppongmhjkpfnbhagpmjfkannfbllamg', label: 'Wappalyzer' },
  gbmdgpbipfallnflgajpaliibnhdgobh: { chromeId: 'gbmdgpbipfallnflgajpaliibnhdgobh', label: 'JSON Viewer' },
  fngmhnnpilhplaeedifhccceomclgfbg: { chromeId: 'fngmhnnpilhplaeedifhccceomclgfbg', label: 'EditThisCookie' },
  padekgcemlokbadohgkifijomclgjgif: { chromeId: 'padekgcemlokbadohgkifijomclgjgif', label: 'Proxy SwitchyOmega' },
  hlepfoohegkhhmjieoechaddaejaokhf: { chromeId: 'hlepfoohegkhhmjieoechaddaejaokhf', label: 'Refined GitHub' },
  bkhaagjahfmjljalopjnoealnfndnagc: { chromeId: 'bkhaagjahfmjljalopjnoealnfndnagc', label: 'Octotree' },
};
