import { useEffect, useState } from 'react';
import { assetUrl } from '../../assetUrl';
import AtlasSprite from '../MainScreenPage/AtlasSprite';
import styles from './style.module.css';

// widgets/redux/loadingwidget.lua, legacy branch (no loading_screen_keys selected): a random
// LOADING_IMAGES[SPECIAL_EVENTS.NONE] fill over TEMPLATES.old.BackgroundSpiral and BackgroundVignette.
// Loading tips (Profile:GetLoadingTipsOption) are not ported, so the text sits at the no-tips position.

const IMAGES_ROOT = assetUrl('dst/data/images');
// constants.lua FRONTEND_PORTAL_COLOUR.
const FRONTEND_PORTAL_COLOUR: [number, number, number] = [245 / 255, 232 / 255, 204 / 255];
// prefabs/event_deps.lua LOADING_IMAGES[SPECIAL_EVENTS.NONE] has 8 entries.
const LEGACY_IMAGE_COUNT = 8;
// LoadingWidget:KeepAlive NEXT_STATE, in seconds.
const NEXT_STATE = 1.0;
// STRINGS.UI.NOTIFICATION.LOADING.
const LOADING = '加载中';
const ELLIPSES = ['.', '..', '...'];

type LoadingPageProps = {
  loadError?: string;
};

export default function LoadingPage({ loadError }: LoadingPageProps) {
  const [imageRandom] = useState(() => Math.floor(Math.random() * LEGACY_IMAGE_COUNT) + 1);
  const [elipseState, setElipseState] = useState<number | undefined>(undefined);

  useEffect(() => {
    document.title = LOADING;
    const timer = window.setInterval(() => {
      setElipseState(state => (state === undefined ? 0 : (state + 1) % ELLIPSES.length));
    }, NEXT_STATE * 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <main className={styles.page} aria-label={LOADING} aria-busy={!loadError}>
      <AtlasSprite
        assetRoot={IMAGES_ROOT}
        atlas="bg_spiral"
        sprite="bg_spiral.tex"
        className={styles.fillScreen}
        tint={FRONTEND_PORTAL_COLOUR}
      />
      <AtlasSprite assetRoot={IMAGES_ROOT} atlas="bg_vignette" sprite="vignette.tex" className={styles.fillScreen} />
      <AtlasSprite
        assetRoot={IMAGES_ROOT}
        atlas={`bg_spiral_fill${imageRandom}`}
        sprite={`bg_image${imageRandom}.tex`}
        className={styles.fillScreen}
      />
      {loadError ? (
        <div className={styles.error}>
          <b>游戏载入失败</b>
          <span>{loadError}</span>
        </div>
      ) : (
        <div className={styles.loading}>
          {LOADING}
          {elipseState === undefined ? '' : ELLIPSES[elipseState]}
        </div>
      )}
    </main>
  );
}
