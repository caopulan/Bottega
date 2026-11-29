Pod::Spec.new do |s|
  s.name           = 'T3PrivatePush'
  s.version        = '1.0.0'
  s.summary        = 'Shared Keychain credentials and iOS 26 WidgetKit push token bridge for T3 Chunqiu private APNs.'
  s.description    = 'Stores minimal read-only widget snapshot credentials in the shared iOS Keychain and bridges WidgetPushHandler tokens.'
  s.author         = 'T3 Chunqiu'
  s.homepage       = 'https://t3tools.com'
  s.platforms      = {
    :ios => '18.0',
  }
  s.source         = { :path => '.' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }
  s.source_files = '**/*.{h,m,mm,swift}'
end
