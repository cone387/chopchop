/* global module, process */
/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'top.cone387.chopchop',
  productName: 'ChopChop',
  copyright: 'Copyright © 2026 ChopChop',
  electronVersion: '35.7.5',
  directories: {
    buildResources: 'resources',
    output: 'dist-store'
  },
  files: ['out/**/*'],
  extraResources: [
    {
      from: 'resources',
      to: '.',
      filter: ['**/*', '!appx/**']
    }
  ],
  protocols: [
    {
      name: 'ChopChop',
      schemes: ['chopchop']
    }
  ],
  win: {
    icon: 'resources/icon.ico',
    target: [
      {
        target: 'appx',
        arch: ['x64']
      }
    ]
  },
  appx: {
    applicationId: 'ChopChop',
    displayName: 'ChopChop Todo',
    identityName: process.env.MS_STORE_IDENTITY_NAME || '414B0932.ChopChopTodo',
    publisher: process.env.MS_STORE_PUBLISHER || 'CN=41D54E7E-EE24-437E-9C63-4449A52FC082',
    publisherDisplayName: process.env.MS_STORE_PUBLISHER_DISPLAY_NAME || '毕裘一',
    backgroundColor: '#D6282F',
    languages: ['zh-CN', 'en-US']
  },
  mac: {
    icon: 'resources/icon.png',
    category: 'public.app-category.productivity',
    hardenedRuntime: false,
    target: [
      {
        target: 'mas',
        arch: ['universal']
      }
    ]
  },
  mas: {
    hardenedRuntime: false,
    entitlements: 'packaging/entitlements.mas.plist',
    entitlementsInherit: 'packaging/entitlements.mas.inherit.plist',
    provisioningProfile: process.env.MAS_PROVISIONING_PROFILE || 'packaging/embedded.provisionprofile'
  },
  publish: null
}
