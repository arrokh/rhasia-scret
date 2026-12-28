"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import layout from "./landing-poster-layout.json";
import styles from "./landing-phone-poster.module.css";
import screenStyles from "./landing-phone-screen.module.css";

const { phone, showcase } = layout;

/**
 * The poster is only used where the real DOM preview matches the 390px phone viewport of the 3D screen:
 * below Tailwind's `sm` breakpoint (640px), so no responsive variant differs between the two.
 */
export const LANDING_PHONE_POSTER_MEDIA = "(max-width: 639px)";
/** Below this width the device showcase is a light static image instead of a 3D scene. */
export const LANDING_LIGHT_SHOWCASE_MEDIA = "(max-width: 720px)";
/** Same breakpoint as the showcase camera's compact layout. */
export const LANDING_WIDE_SHOWCASE_MEDIA = "(min-width: 901px)";
/** Stands in for `<img src>` where no `<source>` matches, so those viewports download nothing. */
const TRANSPARENT_PIXEL = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
/** The phone body box that CSS sizes and that both the poster and the 3D camera follow. */
export const LANDING_PHONE_BODY_SIZE = Object.freeze({
  heightRatio: phone.bodyHeightRatio,
  aspect: phone.bodyAspect,
});

const percent = (fraction: number) => `${fraction * 100}%`;

export const landingPhoneBodyBoxStyle = {
  "--landing-phone-body-height-ratio": phone.bodyHeightRatio,
  "--landing-phone-body-aspect": phone.bodyAspect,
} as CSSProperties;

const posterImageStyle: CSSProperties = {
  left: percent(-phone.body.left / phone.body.width),
  top: percent(-phone.body.top / phone.body.height),
  width: percent(1 / phone.body.width),
  height: percent(1 / phone.body.height),
};
const posterScreenStyle: CSSProperties = {
  left: percent(phone.screen.left),
  top: percent(phone.screen.top),
  width: percent(phone.screen.width),
  height: percent(phone.screen.height),
};

/**
 * The 3D phone body and its shadow as a static image, with the real DOM preview placed on the 3D screen
 * rectangle. On poster viewports it is the phone for the whole visit and exposes the body bounds the journey
 * layout follows.
 */
export function LandingPhonePoster({ children, onImageError }: { children: ReactNode; onImageError: () => void }) {
  const imageRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    // An image can fail before hydration, when React has not attached its error listener yet.
    const image = imageRef.current;
    if (!image || !image.complete || image.naturalWidth > 0) return;
    if (image.currentSrc && !image.currentSrc.startsWith("data:")) onImageError();
  }, [onImageError]);

  return (
    <div className={styles.phonePoster} data-landing-phone-poster data-landing-phone-body-bounds>
      <picture>
        <source media={LANDING_PHONE_POSTER_MEDIA} srcSet={phone.src} type="image/webp" />
        {/* A static, pre-encoded derivative of the 3D model: the image optimizer would only add a request. */}
        <img
          ref={imageRef}
          className={styles.phonePosterImage}
          style={posterImageStyle}
          src={TRANSPARENT_PIXEL}
          alt=""
          width={phone.width}
          height={phone.height}
          decoding="async"
          fetchPriority="high"
          draggable={false}
          onError={onImageError}
        />
      </picture>
      <div className={styles.phonePosterScreen} style={posterScreenStyle} data-landing-phone-poster-screen>
        <div className={`${screenStyles.phoneScreenFrame} ${styles.phonePosterScreenContent}`}>{children}</div>
      </div>
    </div>
  );
}

/**
 * Light, text-free stand-in for the 3D device showcase (four devices in the expand pose, with shadows).
 * `progress` follows the 3D showcase: 0 hidden, 0.5 expanded, 1 departed.
 */
export function LandingLightShowcaseImage({
  imageRef,
  onLoad,
  onError,
}: {
  imageRef: (image: HTMLImageElement | null) => void;
  onLoad: () => void;
  onError: () => void;
}) {
  return (
    <picture>
      <source media={LANDING_WIDE_SHOWCASE_MEDIA} srcSet={showcase.wide.src} type="image/webp" />
      {/* Decorative, static and already encoded; the parent showcase carries the accessible label. */}
      <img
        ref={imageRef}
        className={styles.lightShowcaseImage}
        src={showcase.compact.src}
        alt=""
        width={showcase.compact.width}
        height={showcase.compact.height}
        decoding="async"
        draggable={false}
        onLoad={onLoad}
        onError={onError}
      />
    </picture>
  );
}
