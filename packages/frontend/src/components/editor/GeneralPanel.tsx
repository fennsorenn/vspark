/**
 * The General tab of the Settings window: settings of this browser rather
 * than of the project. Today that is the language (the start page and the
 * docs page keep their own pickers).
 */
import { useTranslation } from 'react-i18next';
import { HelpButton } from '../../help/HelpButton';
import { LanguageSwitcher } from '../LanguageSwitcher';
import { sectionHeaderStyle, sectionStyle } from './AccountsPanel';

export function GeneralPanel() {
  const { t } = useTranslation('topbar');
  return (
    <div className="vs-general-panel">
      <div style={sectionStyle}>
        <div style={sectionHeaderStyle}>
          <span
            style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}
          >
            <label htmlFor="vs-settings-language">
              {t('settings.general.language')}
            </label>
            <HelpButton
              topic="overview"
              anchor="language"
              tip={t('settings.general.languageHelp')}
            />
          </span>
        </div>
        <LanguageSwitcher
          id="vs-settings-language"
          className="vs-settings-language"
        />
        <div style={hint}>{t('settings.general.languageHint')}</div>
      </div>
    </div>
  );
}

const hint: React.CSSProperties = {
  fontSize: 11,
  color: '#888',
  marginTop: 6,
};
