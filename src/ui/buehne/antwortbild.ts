/*
 * Kleines Bild vor einer Antwort, erraten aus ihrem Text (Deutsch und Englisch). Reine Zierde: verrät nie den Ausgang
 * und fehlt, wenn nichts passt. Erste passende Zeile gewinnt, Genaues steht deshalb vor Allgemeinem.
 */
const REGELN: [string, RegExp][] = [
  ['🐕', /\bhund|\bdog\b|\bdogs\b|welpe|puppy/i], ['🐈', /\bkatze|\bkater\b|\bcats?\b/i], ['🐟', /\bfisch|\bfish\b/i], ['🦆', /\bente\b|\benten\b|\bducks?\b/i], ['🐓', /\bhuhn|hühner|\bchicken|\bhen\b/i],
  ['💍', /heirat|antrag machen|verlob|\bmarry|propos(?:e|al)|engag(?:ed|ement)|trauring|hochzeit|wedding/i],
  ['💔', /trenn(?:en|st|ung)|schluss machen|verlass(?:en)? (?:ihn|sie)|break up|split up|scheidung|divorce/i],
  ['💋', /küss|\bkuss|\bkiss/i], ['🌹', /flirt|blume|\bstrauß|rose\b|flowers|bouquet/i], ['🫂', /umarm|\bhug\b|\bhugs\b|in den arm|tröst|\bcomfort\b/i], ['❤️', /\bliebe\b|\bherz|\blove\b|\bheart/i],
  ['⚖️', /anwalt|anwält|verklag|\bklage|gericht\b|lawyer|\bsue\b|court\b|legal|rechtlich/i], ['🚓', /polizei|anzeige|anzeigen|police|report (?:him|her|it|them)|melden\b/i], ['📜', /vertrag|testament|contract|\bwill\b (?:schreiben|write)|urkunde|paragraf/i],
  ['🏥', /krankenhaus|hospital|notaufnahme|klinik|clinic/i], ['🩺', /\barzt|ärzt|doctor|untersuch|check-?up/i], ['💊', /tablette|medikament|medicine|\bpill/i],
  ['🎰', /casino|\bwett(?:e|en)\b|\bbet\b|\bgambl|lotto|\bzocken/i], ['🎲', /würfel|\bdice\b|münze werfen|flip a coin|coin toss|zufall|risik|\brisk/i],
  ['📈', /invest|aktien|\bshares\b|anlegen/i], ['🏦', /\bkredit|\bloan\b|\bbank\b|sparkasse|sparen|\bsave (?:it|the money|up)/i], ['🧾', /rechnung|quittung|\binvoice|\breceipt|steuer|\btax/i],
  ['💸', /verschenk|spende|donat|give (?:it|the money) away|ausgeben|\bspend\b|verprass|trinkgeld|\btip\b/i],
  ['💶', /geld|bezahl|\bzahl(?:en|e|st)?\b|\bpay|\bmoney|\bcash|kaufen|\bbuy\b|\bpreis|\bprice|leihen|\blend|[€$£]|gehalt|salary|\blohn|\bverkauf|\bsell\b|honorar|\bfee\b|kosten/i],
  ['📞', /anruf|\bruf(?:en|st|e)?\b.*\ban\b|telefon|\bphone|\bcall (?:him|her|them|the|your|a|mum|dad)|\bring\b/i], ['✉️', /\bbrief|\bletter\b|\bpost\b|e-?mail|\bmail\b|\bschreiben\b|\bwrite\b|nachricht|\bmessage|\btext (?:him|her|them)/i],
  ['📸', /\bfoto|\bphoto|\bselfie|knips|\bpicture\b/i], ['🎥', /\bfilm|\bvideo|kamera|camera|livestream|\bstream/i], ['📱', /handy|online|internet|\bapp\b|\bposten|posting|google|\bnetz\b|social media|likes/i], ['💻', /computer|laptop|programm|hacken|\bhack\b/i], ['📺', /fernseh|\btv\b|serie|sofa|\bcouch/i],
  ['🎤', /\bsing|\bsong|\blied\b|karaoke|rede halten|mikrofon|speech|microphone/i], ['🎸', /gitarre|guitar|\bband\b|musik|\bmusic|konzert|concert/i], ['💃', /\btanz|\bdanc/i], ['🎭', /schauspiel|\bact\b|\btheater|theatre|verkleid|dress up|\brolle\b|dramatisch|dramatic/i], ['🎨', /\bmalen|\bmalst|\bpaint|\bzeichn|\bdraw\b|kunst|\bart\b/i],
  ['🍻', /\bbier|\bbeer|kneipe|\bpub\b|anstoßen|\brunde\b.*(?:aus|geben)|\bround of|\bdrinks?\b|schnaps|trinken|\bwein\b|\bwine\b/i], ['🍾', /sekt|champagn|feiern|celebrat|\bparty|feier\b/i], ['☕', /kaffee|coffee|\btee\b|\btea\b/i], ['🍰', /kuchen|\bcake|keks|\bcookie|\bbiscuit|torte|\beis\b|ice cream|schokolade|chocolate/i], ['🍝', /\bessen\b|\bisst\b|\beat\b|kochen|\bcook\b|\bsuppe|\bsoup|nudel|pizza|dinner|frühstück|breakfast|\bwurst|sandwich|\bkäse|\bcheese/i],
  ['👊', /\bschlag(?:en|e|st)?\b|\bprügel|\bpunch|\bhit (?:him|her|back)|\bfight|kämpf|ohrfeige|\bslap|zuschlag/i], ['🗯️', /\bschrei|anbrüll|\bbrüll|\bshout|\byell|\bscream|\blaut\b|\bloud|beschwer|complain|\bschimpf|\bstreit|\bargue/i],
  ['🏃', /weglauf|wegrenn|\brenn|\bflieh|\bflucht|\brun\b|\brun away|\bflee|\bescape|abhau|verschwind|\bsprint|\bjogg/i], ['🙈', /versteck|\bhide\b|\bhiding|so tun, als|\bpretend|unsichtbar|wegsch(?:au|en)|look away|ignorier|\bignore/i], ['🤫', /schweig|still(?: |$)|nichts sagen|say nothing|geheim|\bsecret|\bquiet|heimlich|verschweig|für dich behalten|keep it to yourself/i], ['🤥', /\blüg|\blie\b|\blying|schwindel|ausrede|\bexcuse|flunker|abstreiten|\bdeny|leugn/i],
  ['🙏', /entschuldig|apologi|\bsorry|verzeih|forgiv|\bbitten\b|\bbeten|\bpray|\bbeg\b|anflehen/i], ['🤝', /helfen|\bhilf|\bhelp|unterstütz|\bsupport\b|einig|kompromiss|compromise|verhandel|negotiat|\bdeal\b|zusammen|\btogether|gemeinsam|vermitteln|mediate|\bteilen|\bshare\b/i],
  ['🏡', /garten|\bgarden/i], ['🚚', /umzieh|umzug|\bmove (?:in|out|house|away)|einziehen|ausziehen/i], ['🏠', /zu hause|nach hause|\bhome\b|wohnung|\bflat\b|apartment|\bhaus\b|\bhouse\b|\bzimmer|\broom\b/i], ['🚪', /\btür|\bdoor|rausgeh|rausgehen|\bgehen\b|\bleave\b|\bwalk out|\bwalk away|\bgeh(?:st)?\b.*\bweiter|hinausge/i],
  ['✈️', /flug|\bfly\b|\bflight|\breis(?:e|en)\b|\btravel|urlaub|holiday|vacation|ausland|abroad|\btrip\b/i], ['🚗', /\bauto\b|\bcar\b|\bfahren\b|\bdrive\b|taxi/i], ['🚲', /fahrrad|\bbike|bicycle/i], ['🚆', /\bzug\b|\bbahn\b|\btrain\b|\bbus\b/i], ['🏖️', /strand|\bbeach|schwimm|\bswim|\bmeer\b|\bsea\b|\bpool\b/i], ['🏕️', /\bzelt|\bcamp|\bwald\b|\bwoods\b|forest|\bnatur|wandern|\bhike/i],
  ['📚', /\blern|\blearn|\bstud(?:y|ier)|\bbuch|\bbooks?\b|\blesen\b|\bread\b|nachhilfe|\bpauk|\bkurs\b|\bcourse|weiterbild/i], ['🔎', /\bsuch|\bsearch|\blook for|nachforsch|recherch|\bresearch|\bprüf|\bcheck\b|\binvestigat|nachseh|\binspect|untersuch|\bfind out|herausfind|genauer/i],
  ['🗂️', /organis|organiz|\bplan\b|\bplane|ordnen|\bliste\b|\blist\b|tabelle|spreadsheet|\bsortier/i], ['💼', /\bjob\b|kündig|\bquit\b|\bresign|\bchef\b|\bboss\b|\barbeit|\bwork\b|bewerb|\bapply|überstunden|overtime|\bfirma\b|\bcompany/i],
  ['🛠️', /reparier|\brepair|\bfix\b|\bbauen|\bbaust|\bbuild|basteln|\btinker|werkzeug|\bschraub|\bhammer/i], ['🧹', /aufräum|\bputz|\bclean|\btidy|\bwisch/i], ['🗑️', /wegwerf|wegschmeiß|\bthrow (?:it|them) (?:away|out)|\bmüll|\bbin\b|\btrash|entsorg|lösch|\bdelete/i],
  ['🎁', /\bgeschenk|\bgift|\bpresent\b|schenken|überrasch|\bsurpris/i], ['😂', /\blach|\blaugh|\bwitz|\bjoke|\blustig|\bfunny|\bkicher|\bgrins|\bgrin\b/i], ['😭', /\bwein(?:en|st|e)\b|\bcry\b|\btränen|\btears|heul/i], ['😴', /\bschlaf|\bsleep|\bbett\b|\bbed\b|hinlegen|\bnap\b|ausruh|\brest\b/i], ['🧘', /ruhig|\bcalm|\batme|\bbreath|entspann|\brelax|meditier|gelassen|cool bleiben/i],
  ['⏳', /\bwarte|\bwait|abwarten|später|\blater\b|aussitzen|morgen\b|tomorrow|bedenkzeit|\btime to think|drüber schlafen/i], ['🚫', /\babsag|ablehn|\bdecline|\brefus|\bnein\b|^no\b|\bnicht mitmachen|\bdankend|\bverweiger|\bstop\b|verbiet|\bforbid|lieber nicht|rather not|turn (?:it|them|him|her) down/i],
  ['🏋️', /trainier|\btrain (?:hard|more|harder)|\bfitness|\bgym\b|\bsport\b|\bmuskel/i], ['🔥', /\bfeuer|\bfire\b|anzünd|verbrenn|\bburn/i], ['🔑', /schlüssel|\bkey\b|aufschließ|\bunlock/i], ['🛡️', /\bschütz|\bprotect|verteidig|\bdefend|versicher|insur/i], ['👑', /\bkönig|\bking\b|queen|\bkrone\b|\bcrown/i], ['🗳️', /\bwähl|\bvote|abstimm|partei\b|politik/i], ['🏆', /\bgewinn|\bwin\b|\bsieg|rekord|\brecord\b|meister/i],
  ['👶', /\bbaby|\bkinder?\b|\bkids?\b|\bchild/i], ['👗', /anzieh|\bkleid|\bdress|\boutfit|\banzug|\bsuit\b|\bhose|trousers|\bschuh|\bshoes?\b|\bhut\b|\bhat\b/i], ['🎧', /\bhör zu|zuhör|\blisten/i], ['🗣️', /\bred(?:e|en|est)\b|\bsprech|\bansprech|\btalk|\bspeak|\berzähl|\btell\b|\bsagen\b|\bsagst|\bsay\b|\bfrag|\bask\b|\bgespräch|erklär|\bexplain|ehrlich|\bhonest|wahrheit|\btruth/i],
  ['✍️', /unterschreib|\bsign\b|unterschrift|\bnotier|aufschreib|\bnote\b/i], ['👋', /\bwink|\bwave\b|\bgrüß|\bgreet|verabschied|\bgoodbye|\bhallo\b|\bhello/i], ['👍', /\bannehm|\baccept|\bzusag|zustimm|\bagree|\bmitmach|\bjoin\b|\bja\b|^yes\b|\bgern|\bsofort\b|einverstanden|\bdabei\b|\bakzeptier/i],
  ['💡', /\bidee|\bidea|\btrick|\bvorschlag|\bsuggest|erfind|\binvent|\btipp/i], ['👀', /\bzuschau|\bbeobacht|\bwatch\b|\bansehen|\banschau|\blook at|\bstarr|\bstare|hinschau/i], ['🍀', /glück|\bluck|\bhoff|\bhope/i],
];

const cache = new Map<string, string | undefined>();

export function antwortBild(label: string): string | undefined {
  if (cache.has(label)) return cache.get(label);
  if (cache.size > 2000) cache.clear();
  // Wörtliche Rede ohne eigenes Bild bekommt eine Sprechblase.
  const hit = REGELN.find(([, re]) => re.test(label))?.[0] ?? (/^[„“"‘']/.test(label) ? '💬' : undefined);
  cache.set(label, hit);
  return hit;
}
export const ANTWORT_EMOJIS = REGELN.map(([e]) => e);
