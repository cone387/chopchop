/* global module, process */
const isDarwin = process.platform === 'darwin'
const appleTeamId = (process.env.APPLE_TEAM_ID || '3GB4JPZU5X').trim()
const masBuildNumber = (process.env.MAS_BUILD_NUMBER || '').trim()

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'top.cone387.chopchop',
  productName: 'ChopChop',
  copyright: 'Copyright © 2026 ChopChop',
  ...(isDarwin && masBuildNumber ? { buildVersion: masBuildNumber } : {}),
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
    },
    ...(isDarwin
      ? [
          {
            from: 'packaging/PrivacyInfo.xcprivacy',
            to: 'PrivacyInfo.xcprivacy'
          }
        ]
      : [])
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
    extendInfo: {
      ElectronTeamID: appleTeamId,
      ITSAppUsesNonExemptEncryption: false,
      LSMultipleInstancesProhibited: true
    },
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
