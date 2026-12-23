// Logo dan nama di header: milik PT bila sudah diunggah, selain itu PresensiPro.
export const brandOf = (u?: { companyLogoUrl?: string; companyName?: string } | null) =>
  u?.companyLogoUrl
    ? { source: { uri: u.companyLogoUrl }, name: u.companyName || 'PresensiPro' }
    : { source: require('../../assets/logo-cakra.png'), name: 'PresensiPro' };
