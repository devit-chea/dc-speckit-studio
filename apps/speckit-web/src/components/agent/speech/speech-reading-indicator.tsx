/**
 * Decorative circular activity indicator shown while speech is actively playing.
 * Motion is defined in `styles.css` and disabled under `prefers-reduced-motion`.
 */
export function SpeechReadingIndicator() {
  return <span className="sk-speech-reading-indicator" aria-hidden="true" />;
}
