/* App-wide state shared by the modules. */
export const S = {
  muted: true,        // session sound setting: starts muted, one tap on home turns it on for the session
  sid: null,          // series slug open in the player (null = player closed)
  ep: 0,              // 0-based episode index in the player
  sheetSid: null,     // series shown on the series page
  sheetFrom: null     // 'home' | 'player': where the series page was opened from
};
