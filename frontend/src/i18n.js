import { createContext, useContext } from 'react';

export const STRINGS = {
  en: {
    'nav.dashboard': 'Dashboard', 'nav.attendance': 'Attendance', 'nav.people': 'People',
    'nav.groups': 'Groups', 'nav.records': 'Records', 'nav.reports': 'Reports',
    'nav.ai': 'AI Assistant', 'nav.settings': 'Settings', 'nav.logout': 'Log out',
    'att.title': 'Live attendance', 'att.group': 'Group', 'att.allGroups': 'All groups',
    'att.camera': 'Camera', 'att.kiosk': 'Kiosk', 'att.exit': 'Exit kiosk', 'att.recent': 'Last 10 results',
    'att.waiting': 'Waiting for a face…', 'att.connecting': 'Connecting…', 'att.live': 'Live',
    'att.noEntries': 'No results yet',
    'status.marked': 'Marked', 'status.late': 'Late', 'status.already': 'Already marked',
    'status.checked_out': 'Checked out', 'status.spoof_suspected': 'Spoof suspected',
    'status.unknown': 'Not recognised', 'status.no_session': 'No session now', 'status.not_in_group': 'Not in this group',
    'msg.spoof_suspected': 'Please look at the camera directly',
    'msg.unknown': 'Face not recognised, contact operator',
    'msg.no_session': 'No attendance session is open right now',
    'msg.not_in_group': 'You are not part of the selected group',
  },
  hi: {
    'nav.dashboard': 'डैशबोर्ड', 'nav.attendance': 'उपस्थिति', 'nav.people': 'लोग',
    'nav.groups': 'समूह', 'nav.records': 'रिकॉर्ड', 'nav.reports': 'रिपोर्ट',
    'nav.ai': 'एआई सहायक', 'nav.settings': 'सेटिंग्स', 'nav.logout': 'लॉग आउट',
    'att.title': 'लाइव उपस्थिति', 'att.group': 'समूह', 'att.allGroups': 'सभी समूह',
    'att.camera': 'कैमरा', 'att.kiosk': 'किओस्क', 'att.exit': 'किओस्क बंद करें', 'att.recent': 'पिछले 10 परिणाम',
    'att.waiting': 'चेहरे की प्रतीक्षा…', 'att.connecting': 'कनेक्ट हो रहा है…', 'att.live': 'लाइव',
    'att.noEntries': 'अभी कोई परिणाम नहीं',
    'status.marked': 'उपस्थित दर्ज', 'status.late': 'देर से', 'status.already': 'पहले से दर्ज',
    'status.checked_out': 'चेक-आउट', 'status.spoof_suspected': 'नकली चेहरे का संदेह',
    'status.unknown': 'पहचान नहीं हुई', 'status.no_session': 'अभी कोई सत्र नहीं', 'status.not_in_group': 'इस समूह में नहीं',
    'msg.spoof_suspected': 'कृपया सीधे कैमरे की ओर देखें',
    'msg.unknown': 'चेहरा पहचाना नहीं गया, ऑपरेटर से संपर्क करें',
    'msg.no_session': 'अभी कोई उपस्थिति सत्र खुला नहीं है',
    'msg.not_in_group': 'आप चुने हुए समूह का हिस्सा नहीं हैं',
  },
};

export const LangContext = createContext({ lang: 'en', setLang: () => {} });

export function useT() {
  const { lang } = useContext(LangContext);
  return (key) => (STRINGS[lang] && STRINGS[lang][key]) || STRINGS.en[key] || key;
}
export const useLang = () => useContext(LangContext);
