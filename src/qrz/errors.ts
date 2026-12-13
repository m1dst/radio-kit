/**
 * The QRZ Logbook client's errors. Messages are fixed phrases: they never carry the key, the reply
 * or anything QRZ sent, so they are safe to log and to show.
 */
export class QrzError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** QRZ refused the key: wrong key, or the logbook's owner has no subscription that allows FETCH. */
export class QrzRefused extends QrzError {
  constructor() {
    super('QRZ_REFUSED', 'QRZ.com refused the logbook key, or the account has no subscription that allows fetching.');
  }
}

/** QRZ asked the caller to slow down. */
export class QrzLimited extends QrzError {
  constructor() {
    super('QRZ_LIMITED', 'QRZ.com is limiting requests; try again later.');
  }
}

/** QRZ couldn't be reached, timed out or answered with a server error. */
export class QrzUnavailable extends QrzError {
  constructor(detail: 'network' | 'timeout' | 'server') {
    super('QRZ_UNAVAILABLE', `QRZ.com is unavailable (${detail}); try again later.`);
  }
}

/** QRZ answered with something the client can't read. */
export class QrzUnreadable extends QrzError {
  constructor(detail: string) {
    super('QRZ_UNREADABLE', `QRZ.com's reply couldn't be read (${detail}).`);
  }
}

/** The caller asked for an option outside the FETCH grammar. */
export class QrzOptionError extends QrzError {
  constructor(detail: string) {
    super('QRZ_OPTION', `Not a QRZ fetch option: ${detail}.`);
  }
}
