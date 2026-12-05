/** Club branding settings: the logo image and website/contact addresses (pure; Node, Workers and browsers). */
export {
  CLUB_LOGO_MAX_BYTES,
  CLUB_LOGO_TYPES,
  checkLogoBytes,
  logoDataUri,
  parseLogoDataUri,
  sniffImageType,
  type ClubLogoType,
  type LogoCheck,
} from './logo.js';
export { isValidClubUrl, isValidContactEmail } from './url.js';
