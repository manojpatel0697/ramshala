// Parent-facing WhatsApp text in English, Kannada and Hindi — written by us, no translation service.
// Template bodies are submitted to Meta once per language (same name, language code en / kn / hi).
// Meta rules: a body can't start or end with a variable, and variables appear in order {{1}}, {{2}}, …
export const LANGS = ['en', 'kn', 'hi'];
export const LANG_NAME = { en: 'English', kn: 'ಕನ್ನಡ Kannada', hi: 'हिंदी Hindi' };

const STOP = { en: 'Reply STOP to stop these messages.', kn: 'ಸಂದೇಶಗಳು ಬೇಡವಾದರೆ STOP ಎಂದು ಉತ್ತರಿಸಿ.', hi: 'संदेश बंद करने के लिए STOP लिखें।' };

export const TEMPLATE_TEXT = {
  consent: {
    en: "Hello from {{1}}! We would like to send you {{2}}'s attendance, marks, fee reminders and notices on WhatsApp. Reply YES to agree, or NO if you do not want these messages.",
    kn: 'ನಮಸ್ಕಾರ, {{1}} ಇಂದ! {{2}} ಅವರ ಹಾಜರಾತಿ, ಅಂಕಗಳು, ಶುಲ್ಕ ಜ್ಞಾಪನೆಗಳು ಮತ್ತು ಸೂಚನೆಗಳನ್ನು ನಿಮಗೆ WhatsApp ನಲ್ಲಿ ಕಳುಹಿಸಲು ಬಯಸುತ್ತೇವೆ. ಒಪ್ಪಿಗೆ ಇದ್ದರೆ YES ಎಂದು, ಬೇಡವಾದರೆ NO ಎಂದು ಉತ್ತರಿಸಿ.',
    hi: 'नमस्ते, {{1}} की ओर से! हम आपको {{2}} की हाज़िरी, अंक, फ़ीस रिमाइंडर और सूचनाएँ WhatsApp पर भेजना चाहते हैं। सहमत हों तो YES लिखें, नहीं चाहिए तो NO लिखें।',
  },
  notice: {
    en: `Notice from {{1}}\n\n*{{2}}*\n{{3}}\n\nReply here if you have a question. ${STOP.en}`,
    kn: `ಸೂಚನೆ: {{1}}\n\n*{{2}}*\n{{3}}\n\nಪ್ರಶ್ನೆ ಇದ್ದರೆ ಇಲ್ಲಿ ಉತ್ತರಿಸಿ. ${STOP.kn}`,
    hi: `सूचना: {{1}}\n\n*{{2}}*\n{{3}}\n\nकोई सवाल हो तो यहीं जवाब दें। ${STOP.hi}`,
  },
  absent: {
    en: `Attendance update from {{1}}: {{2}} was marked absent for {{3}} on {{4}}. If this is a mistake, please reply to this message. ${STOP.en}`,
    kn: `ಹಾಜರಾತಿ ಮಾಹಿತಿ ({{1}}): {{2}} ಅವರು {{3}} ತರಗತಿಗೆ {{4}} ರಂದು ಗೈರುಹಾಜರಾಗಿದ್ದಾರೆ. ಇದು ತಪ್ಪಾಗಿದ್ದರೆ ದಯವಿಟ್ಟು ಈ ಸಂದೇಶಕ್ಕೆ ಉತ್ತರಿಸಿ. ${STOP.kn}`,
    hi: `हाज़िरी अपडेट ({{1}}): {{2}} {{3}} की कक्षा में {{4}} को अनुपस्थित रहे। अगर यह गलत है, तो कृपया इस संदेश का जवाब दें। ${STOP.hi}`,
  },
  marks: {
    en: `Marks update from {{1}}: {{2}} scored {{3}} in {{4}}. Reply 1 to see all recent marks. ${STOP.en}`,
    kn: `ಅಂಕಗಳ ಮಾಹಿತಿ ({{1}}): {{2}} ಅವರಿಗೆ {{3}} ಅಂಕಗಳು ({{4}}). ಇತ್ತೀಚಿನ ಎಲ್ಲಾ ಅಂಕಗಳನ್ನು ನೋಡಲು 1 ಎಂದು ಉತ್ತರಿಸಿ. ${STOP.kn}`,
    hi: `अंक अपडेट ({{1}}): {{2}} को {{3}} अंक मिले ({{4}})। सभी हाल के अंक देखने के लिए 1 लिखें। ${STOP.hi}`,
  },
  daily: {
    en: `Today's update from {{1}} for {{2}}: {{3}}. Reply 1 to see all recent marks. ${STOP.en}`,
    kn: `ಇಂದಿನ ಮಾಹಿತಿ ({{1}}) - {{2}}: {{3}}. ಎಲ್ಲಾ ಅಂಕಗಳನ್ನು ನೋಡಲು 1 ಎಂದು ಉತ್ತರಿಸಿ. ${STOP.kn}`,
    hi: `आज का अपडेट ({{1}}) - {{2}}: {{3}}। सभी अंक देखने के लिए 1 लिखें। ${STOP.hi}`,
  },
  fee: {
    en: `Fee reminder from {{1}}: {{2}} for {{3}} is pending, due on {{4}}. {{5}} Please ignore this message if you have already paid. ${STOP.en}`,
    kn: `ಶುಲ್ಕ ಜ್ಞಾಪನೆ ({{1}}): ಬಾಕಿ ಮೊತ್ತ {{2}}, {{3}} ಗಾಗಿ, ಕೊನೆಯ ದಿನಾಂಕ {{4}}. {{5}} ಈಗಾಗಲೇ ಪಾವತಿಸಿದ್ದರೆ ಈ ಸಂದೇಶವನ್ನು ನಿರ್ಲಕ್ಷಿಸಿ. ${STOP.kn}`,
    hi: `फ़ीस रिमाइंडर ({{1}}): {{2}} बाकी है, {{3}} के लिए, अंतिम तिथि {{4}}। {{5}} अगर आप भुगतान कर चुके हैं तो इस संदेश को अनदेखा करें। ${STOP.hi}`,
  },
  receipt: {
    en: 'Payment received by {{1}}: {{2}} for {{3}}. Receipt number {{4}}. Thank you!',
    kn: 'ಪಾವತಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ ({{1}}): {{2}}, {{3}} ಗಾಗಿ. ರಸೀದಿ ಸಂಖ್ಯೆ {{4}}. ಧನ್ಯವಾದಗಳು!',
    hi: 'भुगतान प्राप्त हुआ ({{1}}): {{2}}, {{3}} के लिए। रसीद संख्या {{4}}। धन्यवाद!',
  },
};

// Replies Ramshala sends inside a chat the parent started (free text, no template needed).
const REPLIES = {
  en: {
    office: c => `Thank you for your message. The ${c} office will get back to you.`,
    noConsent: c => `Thank you for your message. The ${c} office will get back to you. To get attendance, marks and fee updates here, reply YES.`,
    yes: c => `Thank you! You will now get attendance, marks, fee reminders and notices from ${c} here. You can also ask questions any time. Reply STOP to stop.`,
    no: c => `Okay. ${c} will not send you automatic WhatsApp messages. If you change your mind, just reply YES.`,
    stop: c => `You have been unsubscribed. ${c} will not send automatic WhatsApp messages to this number. Reply START to subscribe again.`,
    paused: c => `${c} is on a break right now, so automatic replies are paused. The office will get back to you.`,
    payThanks: (c, amt, ref) => `Thank you! We have sent your payment${amt ? ` of ${amt}` : ''}${ref ? ` (UPI ref ${ref})` : ''} to ${c} to confirm. You will get the receipt here.`,
    payDup: (c, ref) => `We already have this payment${ref ? ` (UPI ref ${ref})` : ''}. ${c} will send the receipt here once it is confirmed.`,
    payHere: link => `Pay by UPI here: ${link} and send the payment screenshot to this chat.`,
    payOffice: () => 'Please pay at the centre office.',
  },
  kn: {
    office: c => `ನಿಮ್ಮ ಸಂದೇಶಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ${c} ಕಚೇರಿ ನಿಮಗೆ ಉತ್ತರಿಸುತ್ತದೆ.`,
    noConsent: c => `ನಿಮ್ಮ ಸಂದೇಶಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ${c} ಕಚೇರಿ ನಿಮಗೆ ಉತ್ತರಿಸುತ್ತದೆ. ಹಾಜರಾತಿ, ಅಂಕಗಳು ಮತ್ತು ಶುಲ್ಕದ ಮಾಹಿತಿ ಇಲ್ಲಿ ಪಡೆಯಲು YES ಎಂದು ಉತ್ತರಿಸಿ.`,
    yes: c => `ಧನ್ಯವಾದಗಳು! ಇನ್ನು ಮುಂದೆ ${c} ಇಂದ ಹಾಜರಾತಿ, ಅಂಕಗಳು, ಶುಲ್ಕ ಜ್ಞಾಪನೆಗಳು ಮತ್ತು ಸೂಚನೆಗಳು ಇಲ್ಲಿ ಬರುತ್ತವೆ. ಯಾವಾಗ ಬೇಕಾದರೂ ಪ್ರಶ್ನೆ ಕೇಳಬಹುದು. ನಿಲ್ಲಿಸಲು STOP ಎಂದು ಉತ್ತರಿಸಿ.`,
    no: c => `ಸರಿ. ${c} ನಿಮಗೆ ಸ್ವಯಂಚಾಲಿತ WhatsApp ಸಂದೇಶಗಳನ್ನು ಕಳುಹಿಸುವುದಿಲ್ಲ. ಮನಸ್ಸು ಬದಲಾದರೆ YES ಎಂದು ಉತ್ತರಿಸಿ.`,
    stop: c => `ನಿಮ್ಮನ್ನು ಅನ್‌ಸಬ್‌ಸ್ಕ್ರೈಬ್ ಮಾಡಲಾಗಿದೆ. ${c} ಈ ಸಂಖ್ಯೆಗೆ ಸ್ವಯಂಚಾಲಿತ ಸಂದೇಶಗಳನ್ನು ಕಳುಹಿಸುವುದಿಲ್ಲ. ಮತ್ತೆ ಪಡೆಯಲು START ಎಂದು ಉತ್ತರಿಸಿ.`,
    paused: c => `${c} ಈಗ ವಿರಾಮದಲ್ಲಿದೆ, ಆದ್ದರಿಂದ ಸ್ವಯಂಚಾಲಿತ ಉತ್ತರಗಳು ನಿಂತಿವೆ. ಕಚೇರಿ ನಿಮಗೆ ಉತ್ತರಿಸುತ್ತದೆ.`,
    payThanks: (c, amt, ref) => `ಧನ್ಯವಾದಗಳು! ನಿಮ್ಮ ಪಾವತಿಯನ್ನು${amt ? ` (${amt})` : ''}${ref ? ` (UPI ref ${ref})` : ''} ದೃಢೀಕರಿಸಲು ${c} ಗೆ ಕಳುಹಿಸಿದ್ದೇವೆ. ರಸೀದಿ ಇಲ್ಲಿ ಬರುತ್ತದೆ.`,
    payDup: (c, ref) => `ಈ ಪಾವತಿ${ref ? ` (UPI ref ${ref})` : ''} ಈಗಾಗಲೇ ನಮಗೆ ತಲುಪಿದೆ. ದೃಢೀಕರಿಸಿದ ನಂತರ ${c} ರಸೀದಿಯನ್ನು ಇಲ್ಲಿ ಕಳುಹಿಸುತ್ತದೆ.`,
    payHere: link => `UPI ಮೂಲಕ ಇಲ್ಲಿ ಪಾವತಿಸಿ: ${link} ಮತ್ತು ಪಾವತಿಯ ಸ್ಕ್ರೀನ್‌ಶಾಟ್ ಅನ್ನು ಈ ಚಾಟ್‌ಗೆ ಕಳುಹಿಸಿ.`,
    payOffice: () => 'ದಯವಿಟ್ಟು ಕೇಂದ್ರದ ಕಚೇರಿಯಲ್ಲಿ ಪಾವತಿಸಿ.',
  },
  hi: {
    office: c => `आपके संदेश के लिए धन्यवाद। ${c} का कार्यालय आपको जवाब देगा।`,
    noConsent: c => `आपके संदेश के लिए धन्यवाद। ${c} का कार्यालय आपको जवाब देगा। हाज़िरी, अंक और फ़ीस की जानकारी यहाँ पाने के लिए YES लिखें।`,
    yes: c => `धन्यवाद! अब आपको ${c} से हाज़िरी, अंक, फ़ीस रिमाइंडर और सूचनाएँ यहीं मिलेंगी। आप कभी भी सवाल पूछ सकते हैं। बंद करने के लिए STOP लिखें।`,
    no: c => `ठीक है। ${c} आपको अपने-आप WhatsApp संदेश नहीं भेजेगा। अगर आप मन बदलें, तो YES लिखें।`,
    stop: c => `आपको अनसब्सक्राइब कर दिया गया है। ${c} इस नंबर पर अपने-आप संदेश नहीं भेजेगा। फिर से शुरू करने के लिए START लिखें।`,
    paused: c => `${c} अभी अवकाश पर है, इसलिए अपने-आप जवाब बंद हैं। कार्यालय आपको जवाब देगा।`,
    payThanks: (c, amt, ref) => `धन्यवाद! आपका भुगतान${amt ? ` (${amt})` : ''}${ref ? ` (UPI ref ${ref})` : ''} पुष्टि के लिए ${c} को भेज दिया गया है। रसीद यहीं मिलेगी।`,
    payDup: (c, ref) => `यह भुगतान${ref ? ` (UPI ref ${ref})` : ''} हमें पहले ही मिल चुका है। पुष्टि होने पर ${c} रसीद यहीं भेजेगा।`,
    payHere: link => `UPI से यहाँ भुगतान करें: ${link} और भुगतान का स्क्रीनशॉट इसी चैट में भेजें।`,
    payOffice: () => 'कृपया केंद्र के कार्यालय में भुगतान करें।',
  },
};

/** A reply in the parent's language (English if unknown). */
export const T = (lang, key, ...args) => (REPLIES[lang] || REPLIES.en)[key](...args);

/** Kannada or Devanagari letters in a message → that language; otherwise null (keep what we have). */
export const detectLang = text => (/[ಀ-೿]/.test(text) ? 'kn' : /[ऀ-ॿ]/.test(text) ? 'hi' : null);
