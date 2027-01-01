const appJson = require('./app.json');

module.exports = () => {
  const baseExpo = appJson.expo || {};
  const existingPlugins = Array.isArray(baseExpo.plugins) ? baseExpo.plugins : [];

  const filteredPlugins = existingPlugins.filter((plugin) => {
    const name = Array.isArray(plugin) ? plugin[0] : plugin;
    return name !== 'react-native-maps';
  });

  const androidGoogleMapsKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY;
  const iosGoogleMapsKey = process.env.GOOGLE_MAPS_IOS_API_KEY;

  return {
    ...appJson,
    expo: {
      ...baseExpo,
      android: {
        ...(baseExpo.android || {}),
        config: {
          ...((baseExpo.android && baseExpo.android.config) || {}),
          ...(androidGoogleMapsKey ? { googleMaps: { apiKey: androidGoogleMapsKey } } : {}),
        },
      },
      ios: {
        ...(baseExpo.ios || {}),
        config: {
          ...((baseExpo.ios && baseExpo.ios.config) || {}),
          ...(iosGoogleMapsKey ? { googleMapsApiKey: iosGoogleMapsKey } : {}),
        },
      },
      plugins: filteredPlugins,
    },
  };
};
