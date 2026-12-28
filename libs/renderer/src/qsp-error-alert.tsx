import { qspError$, type PlayerError } from '@qspider/game-state';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { useAtom } from '@xoid/react';
import { useTranslation } from 'react-i18next';

const FailedSaveLoad: React.FC = () => {
  const { t } = useTranslation();
  return (
    <>
      <AlertDialog.Title>{t("This save can't be loaded")}</AlertDialog.Title>
      <AlertDialog.Description>
        {t('It was most likely made in an older version of the player. The save has not been deleted.')}
      </AlertDialog.Description>
    </>
  );
};

const ErrorDetails: React.FC<{ error: PlayerError }> = ({ error }) => {
  const { t } = useTranslation();
  return (
    <>
      <AlertDialog.Title>{t('Error')}</AlertDialog.Title>
      <AlertDialog.Description>
        {t('Error')}: {t(error.description)}
        <br />
        {error.errorCode >= 0 ? (
          <>
            {t('Error code')}: {error.errorCode}
            <br />
          </>
        ) : (
          ''
        )}
        {error.location && (
          <>
            {t('Location')}: {error.location}
            <br />
          </>
        )}
        {error.actionIndex >= 0 ? (
          <>
            {t('Action index')}: {error.actionIndex} <br />
          </>
        ) : (
          ''
        )}
        {error.line >= 0 ? t('Line') + ': ' + error.line : ''}
        <br />
        <code>{error.lineSrc}</code>
      </AlertDialog.Description>
    </>
  );
};

export const QspErrorAlert: React.FC = () => {
  const errorData = useAtom(qspError$);
  const { t } = useTranslation();
  if (!errorData) return null;
  return (
    <AlertDialog.Root open={true} onOpenChange={(): void => qspError$.set(null)}>
      <AlertDialog.Portal container={document.getElementById('portal-container')}>
        <AlertDialog.Overlay className="qsp-overlay" />
        <AlertDialog.Content className="qsp-dialog-container qsp-error-container">
          <div className="qsp-error">
            {errorData.failedSaveLoad ? <FailedSaveLoad /> : <ErrorDetails error={errorData} />}
            <div className="qsp-dialog-buttons">
              <AlertDialog.Cancel className="qsp-button">{t('Close')}</AlertDialog.Cancel>
            </div>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
};
