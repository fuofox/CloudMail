<template>
  <div class="settings-container" :class="{'sys-readonly': !canWriteSetting}">
    <div class="loading" :class="firstLoading ? 'loading-show' : 'loading-hide'">
      <loading/>
    </div>
    <div class="sys-layout" v-if="!firstLoading">
      <div class="sys-topbar">
        <el-input v-model="settingSearch" class="sys-search" clearable
                  :placeholder="$t('searchSettings')" @input="onSettingSearch">
          <template #prefix><Icon icon="lucide:search" width="16" height="16"/></template>
        </el-input>
      </div>
      <div class="sys-wrap">
        <nav class="sys-subnav">
          <div v-for="g in settingGroups" :key="g.key" class="sys-nav-item"
               :class="{on: activeGroup === g.key}" @click="activeGroup = g.key">
            <Icon :icon="g.icon" width="18" height="18"/>
            <span>{{ $t(g.labelKey) }}</span>
          </div>
        </nav>
    <el-scrollbar class="scroll">
      <div class="scroll-body">
        <div class="card-grid">
          <!-- Basic Settings Card -->
          <div v-show="activeGroup === 'basic'" class="settings-card">
            <div class="card-title">{{ $t('websiteSetting') }}</div>
            <div class="card-content">
              <div class="setting-item">
                <div><span>{{ $t('websiteReg') }}</span></div>
                <div>
                  <el-switch @change="change" :before-change="beforeChange" :active-value="0" :inactive-value="1"
                             v-model="setting.register"/>
                </div>
              </div>
              <div class="setting-item">
                <div><span>{{ $t('loginDomain') }}</span></div>
                <div>
                  <el-switch @change="change" :before-change="beforeChange" :active-value="1" :inactive-value="0"
                             v-model="setting.loginDomain"/>
                </div>
              </div>
              <div class="setting-item">
                <div><span>{{ $t('regKey') }}</span></div>
                <div>
                  <el-select
                      @change="change"
                      :style="`width: ${ locale === 'en' ?  100 : 80 }px;`"
                      v-model="setting.regKey"
                      placeholder="Select"
                  >
                    <el-option
                        v-for="item in regKeyOptions"
                        :key="item.value"
                        :label="item.label"
                        :value="item.value"
                    />
                  </el-select>
                </div>
              </div>
              <div class="setting-item">
                <div><span>{{ $t('addAccount') }}</span></div>
                <div>
                  <el-switch @change="change" :before-change="beforeChange" :active-value="0" :inactive-value="1"
                             v-model="setting.addEmail"/>
                </div>
              </div>
              <div class="setting-item">
                <div>
                  <span>{{ $t('multipleEmail') }}</span>
                  <el-tooltip effect="dark" :content="$t('multipleEmailDesc')">
                    <Icon class="warning" icon="fe:warning" width="18" height="18"/>
                  </el-tooltip>
                </div>
                <div>
                  <el-switch @change="change" :before-change="beforeChange" :active-value="0" :inactive-value="1"
                             v-model="setting.manyEmail"/>
                </div>
              </div>
              <div class="setting-item">
                <div>
                  <span>{{ $t('syncDelete') }}</span>
                  <el-tooltip effect="dark" :content="$t('syncDeleteDesc')">
                    <Icon class="warning" icon="fe:warning" width="18" height="18"/>
                  </el-tooltip>
                </div>
                <div>
                  <el-switch @change="change" :before-change="beforeChange" :active-value="0" :inactive-value="1"
                             v-model="setting.syncDelete"/>
                </div>
              </div>
              <div class="setting-item">
                <div>
                  <span>{{ $t('emailPrefix') }}</span>
                </div>
                <div class="forward">
                  <el-button class="opt-button" size="small" type="primary" @click="openEmailPrefix">
                    <Icon icon="lucide:settings" width="18" height="18"/>
                  </el-button>
                </div>
              </div>
            </div>
          </div>

          <!-- Personalization Settings Card -->
          <div v-show="activeGroup === 'appearance'" class="settings-card">
            <div class="card-title">{{ $t('customization') }}</div>
            <div class="card-content">
              <div class="setting-item">
                <div class="title-item"><span>{{ $t('websiteTitle') }}</span></div>
                <div class="email-title">
                  <span>{{ setting.title }}</span>
                  <el-button class="opt-button" size="small" type="primary" @click="editTitleShow = true">
                    <Icon icon="lsicon:edit-outline" width="16" height="16"/>
                  </el-button>
                </div>
              </div>
              <div class="setting-item theme-item">
                <div class="title-item"><span>{{ $t('themeStyle') }}</span></div>
                <div><ThemeSelector/></div>
              </div>
              <div class="setting-item">
                <div class="title-item"><span>{{ $t('loginBoxOpacity') }}</span></div>
                <div>
                  <el-input-number size="small" v-model="loginOpacity" @change="opacityChange" :precision="2"
                                   :step="0.01" :max="1" :min="0"/>
                </div>
              </div>
              <div class="setting-item personalized">
                <div><span>{{ $t('loginBackground') }}</span></div>
                <div>
                  <el-image
                      class="background"
                      :src="cvtR2Url(setting.background)"
                      :preview-src-list="[cvtR2Url(setting.background)]"
                      show-progress
                      fit="cover"
                  >
                    <template #error>
                      <div class="error-image">
                        <Icon icon="ph:image" width="24" height="24"/>
                      </div>
                    </template>
                  </el-image>
                  <div class="background-btn">
                    <el-button class="opt-button" size="small" type="primary" @click="openSetBackground">
                      <Icon icon="lsicon:edit-outline" width="16" height="16"/>
                    </el-button>
                    <el-button class="opt-button" size="small" type="primary" @click="delBackground">
                      <Icon icon="material-symbols:delete-outline-rounded" width="16" height="16"/>
                    </el-button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Email Sending Settings Card -->
          <div v-show="activeGroup === 'mail'" class="settings-card">
            <div class="card-title">{{ $t('emailSetting') }}</div>
            <div class="card-content">
              <div class="setting-item">
                <div><span>{{ $t('receiveEmail') }}</span></div>
                <div>
                  <el-switch @change="change" :before-change="beforeChange" :active-value="0" :inactive-value="1"
                             v-model="setting.receive"/>
                </div>
              </div>
              <div class="setting-item">
                <div>
                  <span>{{ $t('autoRefresh') }}</span>
                  <el-tooltip effect="dark" :content="$t('autoRefreshDesc')">
                    <Icon class="warning" icon="fe:warning" width="18" height="18"/>
                  </el-tooltip>
                </div>
                <div>
                  <el-switch @change="change" :before-change="beforeChange" :active-value="2" :inactive-value="1"
                             v-model="setting.autoRefresh"/>
                </div>
              </div>
              <div class="setting-item">
                <div><span>{{ $t('sendEmail') }}</span></div>
                <div>
                  <el-switch @change="change" :before-change="beforeChange" :active-value="0" :inactive-value="1"
                             v-model="setting.send"/>
                </div>
              </div>
              <div class="setting-item">
                <div>
                  <span>{{ $t('noRecipientTitle') }}</span>
                  <el-tooltip effect="dark" :content="$t('noRecipientDesc')">
                    <Icon class="warning" icon="fe:warning" width="18" height="18"/>
                  </el-tooltip>
                </div>
                <div>
                  <el-switch @change="change" :before-change="beforeChange" :active-value="0" :inactive-value="1"
                             v-model="setting.noRecipient"/>
                </div>
              </div>
              <div class="setting-item">
                <div>
                  <span>{{ $t('sendProviders') }}</span>
                  <el-tooltip effect="dark" :content="$t('sendProvidersDesc')">
                    <Icon class="warning" icon="fe:warning" width="18" height="18"/>
                  </el-tooltip>
                </div>
                <div class="forward">
                  <span>{{ setting.aggregationEnabled === 1 ? $t('aggregationOn') : $t('aggregationOff') }}</span>
                  <el-button class="opt-button" style="margin-top: 0" @click="activeGroup = 'providers'" size="small"
                             type="primary">
                    <Icon icon="lucide:settings" width="16" height="16"/>
                  </el-button>
                </div>
              </div>
              <div class="setting-item">
                <div><span>{{ $t('blackList') }}</span></div>
                <div>
                  <el-button class="opt-button" style="margin-top: 0" @click="openBlackListForm" size="small"
                             type="primary">
                    <Icon icon="lucide:settings" width="16" height="16"/>
                  </el-button>
                </div>
              </div>
              <div class="setting-item">
                <div>
                  <span>{{ $t('autoClean') }}</span>
                  <el-tooltip effect="dark" :content="$t('autoCleanDesc')">
                    <Icon class="warning" icon="fe:warning" width="18" height="18"/>
                  </el-tooltip>
                </div>
                <div class="forward">
                  <span>{{ autoCleanEnabledCount ? $t('autoCleanEnabledCount', { count: autoCleanEnabledCount }) : $t('disabled') }}</span>
                  <el-button class="opt-button" style="margin-top: 0" @click="openAutoClean" size="small"
                             type="primary">
                    <Icon icon="lucide:settings" width="16" height="16"/>
                  </el-button>
                </div>
              </div>
              <div class="setting-item">
                <div><span>{{ $t('imapGatewaySetting') }}</span></div>
                <div class="forward">
                  <span>{{ imapGatewayStatusText }}</span>
                  <el-button class="opt-button" style="margin-top: 0" @click="openImapGateway" size="small"
                             type="primary">
                    <Icon icon="lucide:settings" width="16" height="16"/>
                  </el-button>
                </div>
              </div>
            </div>
          </div>

          <div v-show="activeGroup === 'push'" class="settings-card">
            <div class="card-title">{{ $t('emailPush') }}</div>
            <div class="card-content">
              <div class="setting-item">
                <div><span>{{ $t('tgBot') }}</span></div>
                <div class="forward">
                  <span>{{ setting.tgBotStatus === 0 ? $t('enabled') : $t('disabled') }}</span>
                  <el-button class="opt-button" size="small" type="primary" @click="openTgSetting">
                    <Icon icon="lucide:settings" width="18" height="18"/>
                  </el-button>
                </div>
              </div>
              <div class="setting-item">
                <div><span>{{ $t('otherEmail') }}</span></div>
                <div class="forward">
                  <span>{{ setting.forwardStatus === 0 ? $t('enabled') : $t('disabled') }}</span>
                  <el-button class="opt-button" size="small" type="primary" @click="openThirdEmailSetting">
                    <Icon icon="lucide:settings" width="18" height="18"/>
                  </el-button>
                </div>
              </div>
              <div class="setting-item">
                <div><span>{{ $t('webhook') }}</span></div>
                <div class="forward">
                  <span>{{ setting.webhookStatus === 0 ? $t('enabled') : $t('disabled') }}</span>
                  <el-button class="opt-button" size="small" type="primary" @click="openWebhookSetting">
                    <Icon icon="lucide:settings" width="18" height="18"/>
                  </el-button>
                </div>
              </div>
              <div class="setting-item">
                <div><span>{{ $t('forwardingRules') }}</span></div>
                <div class="forward">
                  <span>{{ setting.ruleType === 0 ? $t('forwardAll') : $t('rules') }}</span>
                  <el-button class="opt-button" size="small" type="primary" @click="openForwardRules">
                    <Icon icon="lucide:settings" width="18" height="18"/>
                  </el-button>
                </div>
              </div>
            </div>
          </div>

          <!-- Object Storage Card -->
          <div v-show="activeGroup === 'oss'" class="settings-card">
            <div class="card-title">{{ $t('oss') }}</div>
            <div class="card-content">
              <div class="setting-item">
                <div>
                  <span>{{ $t('s3Configuration') }}</span>
                </div>
                <div class="r2domain">
                  <el-button class="opt-button" size="small" type="primary" @click="addS3Show = true">
                    <Icon icon="lucide:settings" width="16" height="16"/>
                  </el-button>
                </div>
              </div>
              <div class="setting-item">
                <div>
                  <span>{{ $t('storageType') }}</span>
                </div>
                <div class="r2domain">
                  <div class="storage-type">
                    <el-tag>{{ setting.storageType }}</el-tag>
                  </div>
                </div>
              </div>
              <div class="setting-item">
                <div>
                  <span>{{ $t('webdavConfiguration') }}</span>
                </div>
                <div class="r2domain">
                  <el-button class="opt-button" size="small" type="primary" @click="openWebdav">
                    <Icon icon="lucide:settings" width="16" height="16"/>
                  </el-button>
                </div>
              </div>
              <div class="setting-item">
                <div>
                  <span>{{ $t('attStorageType') }}</span>
                </div>
                <div class="r2domain">
                  <div class="storage-type">
                    <el-tag>{{ setting.attStorageType || setting.storageType }}</el-tag>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Turnstile Verification Card -->
          <div v-show="activeGroup === 'security'" class="settings-card">
            <div class="card-title">{{ $t('turnstileSetting') }}</div>
            <div class="card-content">
              <div class="setting-item">
                <div><span>{{ $t('signUpVerification') }}</span></div>
                <div>
                  <el-button class="opt-button" size="small" type="primary" @click="openRegVerifyCount">
                    <Icon icon="lucide:settings" width="18" height="18"/>
                  </el-button>
                  <el-select
                      @change="change"
                      :style="`width: ${ locale === 'en' ? 100 : 80 }px;`"
                      v-model="setting.registerVerify"
                      placeholder="Select"
                      class="bot-verify-select"
                  >
                    <el-option key="1" :value="0" :label="$t('enable')"/>
                    <el-option key="1" :value="1" :label="$t('disable')"/>
                    <el-option key="1" :value="2" :label="$t('rulesVerify')"/>
                  </el-select>
                </div>
              </div>
              <div class="setting-item">
                <div><span>{{ $t('loginVerification') }}</span></div>
                <div>
                  <el-button class="opt-button" size="small" type="primary"
                             :aria-label="$t('rulesVerify')" @click="openLoginVerifyCount">
                    <Icon icon="lucide:settings" width="18" height="18"/>
                  </el-button>
                  <el-select
                      :model-value="setting.loginVerify"
                      @change="changeField('loginVerify', $event)"
                      :style="`width: ${ locale === 'en' ? 100 : 80 }px;`"
                      class="bot-verify-select"
                  >
                    <el-option :value="0" :label="$t('enable')"/>
                    <el-option :value="1" :label="$t('disable')"/>
                    <el-option :value="2" :label="$t('rulesVerify')"/>
                  </el-select>
                </div>
              </div>
              <div class="setting-item">
                <div><span>{{ $t('addEmailVerification') }}</span></div>
                <div>
                  <el-button class="opt-button" size="small" type="primary" @click="openAddVerifyCount">
                    <Icon icon="lucide:settings" width="18" height="18"/>
                  </el-button>
                  <el-select
                      @change="change"
                      :style="`width: ${ locale === 'en' ? 100 : 80 }px;`"
                      v-model="setting.addEmailVerify"
                      placeholder="Select"
                      class="bot-verify-select"
                  >
                    <el-option key="1" :value="0" :label="$t('enable')"/>
                    <el-option key="1" :value="1" :label="$t('disable')"/>
                    <el-option key="1" :value="2" :label="$t('rulesVerify')"/>
                  </el-select>
                </div>
              </div>
              <div class="setting-item">
                <div><span>Site key</span></div>
                <div class="bot-verify">
                  <span>{{ maskSiteKey(setting.siteKey) }}</span>
                  <el-button class="opt-button" size="small" type="primary" @click="turnstileShow = true">
                    <Icon icon="lsicon:edit-outline" width="16" height="16"/>
                  </el-button>
                </div>
              </div>
              <div class="setting-item">
                <div><span>Secret key</span></div>
                <div class="bot-verify">
                  <span> {{ setting.secretKey }} </span>
                  <el-button class="opt-button" size="small" type="primary" @click="turnstileShow = true">
                    <Icon icon="lsicon:edit-outline" width="16" height="16"/>
                  </el-button>
                </div>
              </div>
            </div>
          </div>

          <div v-show="activeGroup === 'notice'" class="settings-card">
            <div class="card-title">{{ $t('noticeTitle') }}</div>
            <div class="card-content">
              <div class="setting-item">
                <div><span>{{ $t('noticePopup') }}</span></div>
                <div class="forward">
                  <span>{{ setting.notice === 0 ? $t('enabled') : $t('disabled') }}</span>
                  <el-button class="opt-button" size="small" type="primary" @click="openNoticePopupSetting">
                    <Icon icon="lucide:settings" width="18" height="18"/>
                  </el-button>
                </div>
              </div>
              <div class="setting-item">
                <div><span>{{ $t('popUp') }}</span></div>
                <div class="forward">
                  <el-button class="opt-button" size="small" type="primary" @click="openNoticePopup">
                    <Icon icon="mynaui:click-solid" width="18" height="18"/>
                  </el-button>
                </div>
              </div>
            </div>
          </div>

          <div v-show="activeGroup === 'security'" class="settings-card">
            <div class="card-title">Workers AI</div>
            <div class="card-content">
              <div class="setting-item">
                <div><span>{{ $t('codeRecognition') }}</span></div>
                <div>
                  <el-switch @change="changeField('aiCode', $event)" :before-change="beforeChange" :active-value="0" :inactive-value="1"
                             v-model="setting.aiCode"/>
                </div>
              </div>
              <div class="setting-item">
                <div><span>{{ $t('aiSummarySetting') }}</span></div>
                <div>
                  <el-switch @change="changeField('aiSummaryEnabled', $event)" :before-change="beforeChange" :active-value="1" :inactive-value="0"
                             v-model="setting.aiSummaryEnabled"/>
                </div>
              </div>
              <div class="setting-item">
                <div><span>{{ $t('tempMailSetting') }}</span></div>
                <div>
                  <el-switch @change="changeField('tempMailEnabled', $event)" :before-change="beforeChange" :active-value="1" :inactive-value="0"
                             v-model="setting.tempMailEnabled"/>
                </div>
              </div>
              <div class="setting-item">
                <div><span>{{ $t('tempMailMaxSetting') }}</span></div>
                <div>
                  <el-input-number v-model="setting.tempMailMax" :min="1" :max="100" size="small"
                                   @change="changeField('tempMailMax', $event)"/>
                </div>
              </div>
              <div class="setting-item">
                <div><span>{{ $t('codeRecognitionRules') }}</span></div>
                <div class="forward">
                  <el-button class="opt-button" size="small" type="primary" @click="openAiCodeFilter">
                    <Icon icon="lucide:settings" width="18" height="18"/>
                  </el-button>
                </div>
              </div>
            </div>
          </div>

          <!-- OAuth Login Card -->
          <div v-show="activeGroup === 'security'" class="settings-card">
            <div class="card-title">{{ $t('oauthLogin') }}</div>
            <div class="card-content">
              <div class="setting-item" v-for="p in oauthPlatforms" :key="p.key">
                <div>
                  <el-avatar v-if="p.iconType === 'image'" :src="p.icon" :size="22" class="oauth-icon"/>
                  <Icon v-else :icon="p.icon" width="22" height="22" class="oauth-icon"/>
                  <span>{{ p.label }}</span>
                </div>
                <div class="forward">
                  <span>{{ setting[p.key + 'Switch'] === 0 ? $t('enabled') : $t('disabled') }}</span>
                  <el-button class="opt-button" size="small" type="primary" @click="openOauthSetting(p)">
                    <Icon icon="lucide:settings" width="18" height="18"/>
                  </el-button>
                </div>
              </div>
            </div>
          </div>

          <div v-show="activeGroup === 'notice'" class="settings-card about">
            <div class="card-title">{{ $t('about') }}</div>
            <div class="card-content">
              <div class="concerning-item">
                <span>{{ $t('version') }} :</span>
                <el-badge is-dot :hidden="!hasUpdate">
                  <el-button @click="jump('https://github.com/maillab/cloud-mail/releases')">
                    {{ currentVersion }}
                    <template #icon>
                      <Icon icon="qlementine-icons:version-control-16" style="font-size: 20px" color="#1890FF"/>
                    </template>
                  </el-button>
                </el-badge>
              </div>
              <div class="concerning-item">
                <span>{{ $t('community') }} : </span>
                <div class="community">
                  <el-button @click="jump('https://github.com/maillab/cloud-mail')">
                    Github
                    <template #icon>
                      <Icon icon="codicon:github-inverted" width="22" height="22"/>
                    </template>
                  </el-button>
                  <el-button @click="jump('https://t.me/cloud_mail_tg')">
                    Telegram
                    <template #icon>
                      <Icon icon="logos:telegram" width="30" height="30"/>
                    </template>
                  </el-button>
                </div>
              </div>
              <div class="concerning-item">
                <span>{{ $t('support') }} : </span>
                <el-button @click="jump('https://docs.skymail.ink/support.html')">
                  {{ t('supportDesc') }}
                  <template #icon>
                    <Icon color="#79D6B5" icon="simple-icons:buymeacoffee" width="20" height="20"/>
                  </template>
                </el-button>
              </div>
              <div class="concerning-item">
                <span>{{ $t('help') }} : </span>
                <el-button @click="jump('https://docs.skymail.ink')">
                  {{ t('document') }}
                  <template #icon>
                    <Icon color="#79D6B5" icon="lucide:file-text" width="18" height="18"/>
                  </template>
                </el-button>
              </div>
            </div>
          </div>
          <!-- 并入系统设置：用户列表 / 权限控制 / 注册密钥 -->
          <div v-if="activeGroup === 'providers'"><ProviderSetting @changed="onProvidersChanged"/></div>
          <div v-if="activeGroup === 'users'" class="sys-embed"><UserList/></div>
          <div v-if="activeGroup === 'permissions'" class="sys-embed"><RoleList/></div>
          <div v-if="activeGroup === 'regkey'" class="sys-embed"><RegKeyList/></div>
        </div>
      </div>

      <!-- Dialogs remain the same -->
      <el-dialog v-model="editTitleShow" :title="$t('changeTitle')" width="340" @closed="editTitle = setting.title">
        <form @submit.prevent>
          <el-input type="text" :placeholder="$t('websiteTitle')" v-model="editTitle" @keyup.enter="saveTitle"/>
          <el-button type="primary" :loading="settingLoading" @click="saveTitle">{{ $t('save') }}</el-button>
        </form>
      </el-dialog>
      <el-dialog v-model="turnstileShow" :title="$t('addTurnstileSecret')" width="340"
                 @closed="turnstileForm.secretKey = '';turnstileForm.siteKey = ''">
        <form @submit.prevent>
          <el-input type="text" placeholder="Site key" v-model="turnstileForm.siteKey" @keyup.enter="saveTurnstileKey"/>
          <el-input type="password" show-password autocomplete="off" style="margin-top: 15px" placeholder="Secret key" v-model="turnstileForm.secretKey" @keyup.enter="saveTurnstileKey"/>
          <el-button type="primary" :loading="settingLoading" @click="saveTurnstileKey">{{ $t('save') }}</el-button>
        </form>
      </el-dialog>
      <el-dialog v-model="oauthSettingShow" :title="$t('oauthSetting') + ' - ' + oauthForm.label" width="340"
                 @closed="oauthForm.clientId = ''; oauthForm.clientSecret = ''; oauthForm.switch = 1">
        <div class="dialog-content">
          <el-input type="text" :placeholder="$t('clientId')" v-model="oauthForm.clientId"/>
          <el-input type="password" show-password autocomplete="off" style="margin-top: 15px" :placeholder="$t('clientSecret')" v-model="oauthForm.clientSecret" @focus="clearMaskedSecret('oauth')"/>
        </div>
        <template #footer>
          <div class="dialog-footer">
            <el-switch v-model="oauthForm.switch" :active-value="0" :inactive-value="1" :active-text="$t('enable')"
                       :inactive-text="$t('disable')"/>
            <el-button type="primary" :loading="settingLoading" @click="saveOauth">{{ $t('save') }}</el-button>
          </div>
        </template>
      </el-dialog>
      <el-dialog
          v-model="showSetBackground"
          class="cut-dialog"
          @closed="closedSetBackground"
      >
        <template #header>
          <span style="font-size: 18px">
            {{ $t('backgroundTitle') }}
            <el-tooltip>
              <template #content>
                <span>{{ $t('backgroundWarning') }}</span>
              </template>
              <Icon class="title-icon  warning" icon="fe:warning" width="18" height="18"/>
            </el-tooltip>
          </span>
        </template>
        <el-input :placeholder="$t('backgroundUrlDesc')" v-model="backgroundUrl" v-if="!localUpShow"
                  class="background-url" @keyup.enter="saveBackground"/>
        <el-image
            v-if="localUpShow"
            :preview-src-list="[backgroundImage]"
            show-progress
            class="cropper"
            fit="cover"
            :src="backgroundImage"
        ></el-image>
        <div class="cut-button">
          <el-button type="primary" link @click="openCut" v-if="!localUpShow">
            {{ $t('localUpload') }}
          </el-button>
          <el-button type="primary" link @click="localUpShow = false" v-if="localUpShow">
            {{ $t('imageLink') }}
          </el-button>
          <el-button type="primary" :loading="settingLoading" @click="saveBackground">{{ $t('save') }}</el-button>
        </div>
      </el-dialog>
      <el-dialog
          v-model="tgSettingShow"
          class="forward-dialog"
      >
        <template #header>
          <div class="forward-head">
            <span class="forward-set-title">{{ $t('tgBot') }}</span>
            <el-tooltip effect="dark" :content="$t('tgBotDesc')">
              <Icon class="warning" icon="fe:warning" width="18" height="18"/>
            </el-tooltip>
          </div>
        </template>
        <div class="forward-set-body">
          <el-input type="password" show-password autocomplete="off" :placeholder="setting.tgBotToken || $t('tgBotToken')" v-model="tgBotToken" @keyup.enter="tgBotSave"></el-input>
          <el-input-tag tag-type="warning" :placeholder="$t('toBotTokenDesc')" v-model="tgChatId"
                        @add-tag="addChatTag"></el-input-tag>
          <el-input tag-type="warning" :placeholder="$t('customDomainDesc')" v-model="customDomain" @keyup.enter="tgBotSave"></el-input>
          <div class="tg-msg-label">
            <span>{{t('from')}}</span>
            <el-select  v-model="tgMsgFrom" >
              <el-option
                  v-for="item in tgMsgFromOption"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
              />
            </el-select>
          </div>
          <div class="tg-msg-label">
            <span>{{t('recipient')}}</span>
            <el-select  v-model="tgMsgTo" >
              <el-option
                  v-for="item in tgMsgToOption"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
              />
            </el-select>
          </div>
          <div class="tg-msg-label">
            <span>{{t('emailText')}}</span>
            <el-select  v-model="tgMsgText" >
              <el-option
                  v-for="item in tgMsgTextOption"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
              />
            </el-select>
          </div>
          <!-- 红尘整合第 4 批：TG 管理员层 -->
          <div class="tg-msg-label">
            <span>{{ $t('tgPushNormal') }}</span>
            <el-switch v-model="tgPushNormal" :active-value="1" :inactive-value="0"/>
          </div>
          <div class="tg-msg-label">
            <span>{{ $t('tgPushNoone') }}</span>
            <el-switch v-model="tgPushNoone" :active-value="1" :inactive-value="0"/>
          </div>
          <div class="tg-msg-label">
            <span>{{ $t('tgPushSpam') }}</span>
            <el-switch v-model="tgPushSpam" :active-value="1" :inactive-value="0"/>
          </div>
          <div class="tg-actions">
            <el-button :loading="tgActionLoading" @click="tgDetect">{{ $t('tgDetectChatId') }}</el-button>
            <el-button :loading="tgActionLoading" @click="tgTestSend">{{ $t('tgTestSend') }}</el-button>
          </div>
          <div class="tg-tip">{{ $t('tgDetectTip') }}</div>
          <div class="tg-tip" v-if="tgStatusInfo.botUsername">{{ $t('tgBotUsername') }}: @{{ tgStatusInfo.botUsername }}</div>
          <div class="tg-tip">{{ tgStatusInfo.webhookInstalled ? $t('tgWebhookOn') : $t('tgWebhookOff') }}</div>
          <div class="tg-tip" v-if="tgStatusInfo.lastError">{{ tgStatusInfo.lastError }}</div>
          <div class="tg-actions">
            <el-button v-if="!tgStatusInfo.webhookInstalled" :loading="tgActionLoading" type="primary" @click="tgInstall">{{ $t('tgInstallWebhook') }}</el-button>
            <el-button v-else :loading="tgActionLoading" @click="tgUninstall">{{ $t('tgUninstallWebhook') }}</el-button>
          </div>
          <el-input v-model="tgBroadcastText" type="textarea" :rows="2" :placeholder="$t('tgBroadcastPlaceholder')"></el-input>
          <div class="tg-actions">
            <el-button :loading="tgActionLoading" @click="tgBroadcastSend">{{ $t('tgBroadcastSend') }}</el-button>
          </div>
        </div>
        <template #footer>
          <div class="dialog-footer">
            <el-switch v-model="tgBotStatus" :active-value="0" :inactive-value="1" :active-text="$t('enable')"
                       :inactive-text="$t('disable')"/>
            <el-button :loading="settingLoading" type="primary" @click="tgBotSave">
              {{ $t('save') }}
            </el-button>
          </div>
        </template>
      </el-dialog>
      <el-dialog
          v-model="thirdEmailShow"
          class="forward-dialog"
      >
        <template #header>
          <div class="forward-head">
            <span class="forward-set-title">{{ $t('otherEmail') }}</span>
            <el-tooltip effect="dark" :content="$t('otherEmailDesc')">
              <Icon class="warning" icon="fe:warning" width="18" height="18"/>
            </el-tooltip>
          </div>
        </template>
        <div class="forward-set-body">
          <el-input-tag tag-type="warning" :placeholder="$t('otherEmailInputDesc')" v-model="forwardEmail"
                        @add-tag="emailAddTag"></el-input-tag>
        </div>
        <template #footer>
          <div class="dialog-footer">
            <el-switch v-model="forwardStatus" :active-value="0" :inactive-value="1" :active-text="$t('enable')"
                       :inactive-text="$t('disable')"/>
            <el-button :loading="settingLoading" type="primary" @click="forwardEmailSave">
              {{ $t('save') }}
            </el-button>
          </div>
        </template>
      </el-dialog>
      <el-dialog
          v-model="webhookShow"
          class="forward-dialog"
          @closed="webhookFormatShow = false"
      >
        <template #header>
          <div class="forward-head">
            <span class="forward-set-title">{{ $t('webhook') }}</span>
            <el-tooltip effect="dark" :content="$t('webhookDesc')">
              <Icon class="warning" icon="fe:warning" width="18" height="18"/>
            </el-tooltip>
          </div>
        </template>
        <div class="forward-set-body">
          <el-input :placeholder="$t('webhookUrl')" v-model="webhookUrl" @keyup.enter="webhookSave"></el-input>
          <el-input type="password" show-password autocomplete="off" :placeholder="$t('webhookSecret')" v-model="webhookSecret" @keyup.enter="webhookSave" @focus="clearMaskedSecret('webhook')"></el-input>
          <div class="tg-msg-label">
            <span>{{ t('webhookRetry') }}</span>
            <el-input-number v-model="webhookRetry" :min="0" :max="5" controls-position="right"/>
          </div>
          <div class="tg-msg-label">
            <span>{{ t('webhookFullPayload') }}</span>
            <el-switch v-model="webhookFullPayload" :active-value="1" :inactive-value="0"/>
          </div>
          <div style="color:var(--el-text-color-secondary);font-size:12px">{{ t('webhookFullPayloadDesc') }}</div>
          <div v-show="webhookFormatShow" class="webhook-format">
            <pre>Content-Type: application/json
Authorization: &lt;secret&gt;</pre>
            <pre>{{ webhookPayloadExample }}</pre>
          </div>
        </div>
        <template #footer>
          <div class="dialog-footer">
            <el-switch v-model="webhookStatus" :active-value="0" :inactive-value="1" :active-text="$t('enable')"
                       :inactive-text="$t('disable')"/>
            <div class="webhook-footer-right">
              <div class="webhook-format-title" @click="webhookFormatShow = !webhookFormatShow">
                <span>{{ $t('webhookFormat') }}</span>
                <Icon class="webhook-format-icon" :class="{ open: webhookFormatShow }" icon="lucide:chevron-down" width="18" height="18"/>
              </div>
              <el-button :loading="settingLoading" type="primary" @click="webhookSave">
                {{ $t('save') }}
              </el-button>
            </div>
          </div>
        </template>
      </el-dialog>
      <el-dialog
          v-model="forwardRulesShow"
          class="forward-dialog"
      >
        <template #header>
          <div class="forward-head">
            <span class="forward-set-title">{{ $t('forwardingRules') }}</span>
            <el-tooltip effect="dark" :content="$t('forwardingRulesDesc')">
              <Icon class="warning" icon="fe:warning" width="18" height="18"/>
            </el-tooltip>
          </div>
        </template>
        <div class="forward-set-body">
          <el-input-tag :placeholder="$t('ruleUsersInputDesc')" tag-type="warning" v-model="ruleEmail"
                        @add-tag="ruleEmailAddTag"/>
        </div>
        <template #footer>
          <div class="dialog-footer">
            <el-radio-group v-model="ruleType">
              <el-radio :value="0">{{ $t('forwardAll') }}</el-radio>
              <el-radio :value="1">{{ $t('rules') }}</el-radio>
            </el-radio-group>
            <el-button :loading="settingLoading" type="primary" @click="ruleEmailSave">
              {{ $t('save') }}
            </el-button>
          </div>
        </template>
      </el-dialog>
      <el-dialog v-model="regVerifyCountShow" :title="$t('rulesVerifyTitle',{count: regVerifyCount})"
                 @closed="regVerifyCount = setting.regVerifyCount">
        <form @submit.prevent>
          <el-input-number type="text" v-model="regVerifyCount" :min="1" @keyup.enter="saveRegVerifyCount">
          </el-input-number>
          <el-button type="primary" :loading="settingLoading" @click="saveRegVerifyCount">{{ $t('save') }}</el-button>
        </form>
      </el-dialog>
      <el-dialog v-model="loginVerifyCountShow" :title="$t('rulesVerifyTitle',{count: loginVerifyCount})"
                 @closed="loginVerifyCount = setting.loginVerifyCount">
        <form @submit.prevent="saveLoginVerifyCount">
          <el-input-number v-model="loginVerifyCount" :min="1" :precision="0"/>
          <el-button native-type="submit" type="primary" :loading="settingLoading">{{ $t('save') }}</el-button>
        </form>
      </el-dialog>
      <el-dialog v-model="addVerifyCountShow" :title="$t('rulesVerifyTitle',{count: addVerifyCount})"
                 @closed="addVerifyCount = setting.addVerifyCount">
        <form @submit.prevent>
          <el-input-number type="text" v-model="addVerifyCount" :min="1" @keyup.enter="saveAddVerifyCount"/>
          <el-button type="primary" :loading="settingLoading" @click="saveAddVerifyCount">{{ $t('save') }}</el-button>
        </form>
      </el-dialog>
      <el-dialog top="5vh" v-model="noticePopupShow" :title="$t('noticePopup')" class="notice-popup"
                 @closed="resetNoticeForm">
        <form @submit.prevent>
          <el-input v-model="noticeForm.noticeTitle" :placeholder="t('titleDesc')" @keyup.enter="saveNoticePopup"/>
          <div class="notice-line-item">
            <el-select v-model="noticeForm.noticeType">
              <template #prefix>
                <span style="margin-right: 10px">{{ $t('icon') }}</span>
              </template>
              <el-option key="none" label="None" value="none"/>
              <el-option key="primary" label="Primary" value="primary"/>
              <el-option key="success" label="Success" value="success"/>
              <el-option key="warning" label="Warning" value="warning"/>
              <el-option key="info" label="Info" value="info"/>
            </el-select>
            <el-select v-model="noticeForm.noticePosition">
              <template #prefix>
                <span style="margin-right: 10px">{{ $t('position') }}</span>
              </template>
              <el-option key="top-left" :label="t('topLeft')" value="top-left"/>
              <el-option key="top-right" :label="t('topRight')" value="top-right"/>
              <el-option key="bottom-left" :label="t('bottomLeft')" value="bottom-left"/>
              <el-option key="bottom-right" :label="t('bottomRight')" value="bottom-right"/>
            </el-select>
            <el-input-number v-model="noticeForm.noticeWidth">
              <template #prefix>
                {{ $t('width') }}
              </template>
              <template #suffix>
                px
              </template>
            </el-input-number>
            <el-input-number v-model="noticeForm.noticeOffset">
              <template #prefix>
                {{ $t('offset') }}
              </template>
              <template #suffix>
                px
              </template>
            </el-input-number>
            <el-input-number v-model="noticeForm.noticeDuration">
              <template #prefix>
                {{ $t('duration') }}
              </template>
              <template #suffix>
                ms
              </template>
            </el-input-number>
          </div>
          <div class="notice-popup-item">
            <el-input
                v-model="noticeForm.noticeContent"
                :autosize="{ minRows: 15, maxRows: 25 }"
                type="textarea"
                :placeholder="t('noticeContentDesc')"
            />
          </div>
        </form>
        <template #footer>
          <div class="dialog-footer">
            <el-switch v-model="noticeForm.notice" :active-value="0" :inactive-value="1" :active-text="$t('enable')"
                       :inactive-text="$t('disable')"/>
            <div>
              <el-button @click="previewNoticePopup">
                {{ $t('preview') }}
              </el-button>
              <el-button :loading="settingLoading" type="primary" @click="saveNoticePopup">
                {{ $t('save') }}
              </el-button>
            </div>
          </div>
        </template>
      </el-dialog>
      <el-dialog v-model="addS3Show" :title="t('s3Configuration')" width="340" @closed="resetAddS3Form">
        <form @submit.prevent>
          <el-input class="dialog-input" type="text" placeholder="Bucket" v-model="s3.bucket" @keyup.enter="saveS3"/>
          <el-input class="dialog-input" type="text" placeholder="Endpoint" v-model="s3.endpoint" @keyup.enter="saveS3"/>
          <el-input class="dialog-input" type="text" placeholder="Region" v-model="s3.region" @keyup.enter="saveS3"/>
          <el-input class="dialog-input" type="password" show-password autocomplete="off" :placeholder="setting.s3AccessKey || 'Access key'"
                    v-model="s3.s3AccessKey" @keyup.enter="saveS3"/>
          <el-input style="margin-bottom: 10px" type="password" show-password autocomplete="off" :placeholder="setting.s3SecretKey || 'Secret key'" v-model="s3.s3SecretKey" @keyup.enter="saveS3"/>
          <div class="force-path-style">
            <div class="force-path-style-left">
              <span>ForcePathStyle</span>
              <el-tooltip effect="dark" :content="$t('forcePathStyleDesc')">
                <Icon class="warning" icon="fe:warning" width="18" height="18"/>
              </el-tooltip>
            </div>
            <el-switch :before-change="beforeChange" :active-value="0" :inactive-value="1"
                       v-model="s3.forcePathStyle"/>
          </div>
          <div class="s3-button">
            <el-button :loading="clearS3Loading" @click="clearS3">{{ t('clear') }}</el-button>
            <el-button type="primary" :loading="settingLoading && !clearS3Loading" @click="saveS3">{{ t('save') }}</el-button>
          </div>
        </form>
      </el-dialog>
      <el-dialog v-model="webdavShow" :title="t('webdavConfiguration')" width="420">
        <form @submit.prevent>
          <div style="margin-bottom:12px;color:var(--el-text-color-secondary);font-size:13px">{{ t('webdavDesc') }}</div>
          <div class="force-path-style" style="margin-bottom:10px">
            <div class="force-path-style-left"><span>{{ t('webdavEnabled') }}</span></div>
            <el-switch :active-value="1" :inactive-value="0" v-model="webdav.enabled"/>
          </div>
          <div class="force-path-style" style="margin-bottom:10px">
            <div class="force-path-style-left"><span>{{ t('webdavBackend') }}</span></div>
            <el-select v-model="webdav.backend" style="width:190px">
              <el-option value="default" :label="t('webdavBackendDefault')"/>
              <el-option value="webdav" label="WebDAV"/>
            </el-select>
          </div>
          <el-input class="dialog-input" type="text" :placeholder="t('webdavUrl') + ' https://dav.example.com/remote.php/dav/files/user'" v-model="webdav.url"/>
          <el-input class="dialog-input" type="text" :placeholder="t('webdavUsername')" v-model="webdav.username"/>
          <el-input class="dialog-input" type="password" show-password
                    :placeholder="webdav.passwordMask || t('webdavPassword')" v-model="webdav.password"/>
          <el-input class="dialog-input" type="text" :placeholder="t('webdavRoot')" v-model="webdav.root"/>
          <div class="force-path-style" style="margin-bottom:6px">
            <div class="force-path-style-left">
              <span>{{ t('webdavAllowPrivate') }}</span>
              <el-tooltip effect="dark" :content="t('webdavAllowPrivateWarn')">
                <Icon class="warning" icon="fe:warning" width="18" height="18"/>
              </el-tooltip>
            </div>
            <el-switch :active-value="1" :inactive-value="0" v-model="webdav.allowPrivate"/>
          </div>
          <div v-if="webdav.allowPrivate === 1" style="margin-bottom:10px;color:var(--el-color-warning);font-size:12px">
            {{ t('webdavAllowPrivateWarn') }}
          </div>
          <div v-if="webdav.url && webdav.url.startsWith('http://')" style="margin-bottom:10px;color:var(--el-color-danger);font-size:12px">
            {{ t('webdavHttpWarn') }}
          </div>
          <div style="margin-bottom:12px;color:var(--el-text-color-secondary);font-size:12px">{{ t('webdavLimitNote') }}</div>
          <div v-if="webdavSteps.length" style="margin-bottom:12px;font-size:13px">
            <div v-for="(s, i) in webdavSteps" :key="i" :style="{color: s.ok ? 'var(--el-color-success)' : 'var(--el-color-danger)'}">
              {{ s.ok ? '✓' : '✗' }} {{ s.step }}：{{ s.message }}
            </div>
          </div>
          <div class="s3-button">
            <el-button :loading="webdavTesting" @click="testWebdav">{{ t('webdavTest') }}</el-button>
            <el-button type="primary" :loading="webdavSaving" @click="saveWebdav">{{ t('save') }}</el-button>
          </div>
        </form>
      </el-dialog>
      <el-dialog v-model="emailPrefixShow" :title="t('emailPrefix')"  @closed="resetEmailPrefix"  >
        <div class="email-prefix">
          <div>{{ t('atLeast') }}</div>
          <el-input-number v-model="minEmailPrefix" :min="1" :max="20" style="width: 150px" @keyup.enter="saveEmailPrefix" >
            <template #suffix>
              <span>{{ t('character') }}</span>
            </template>
          </el-input-number>
        </div>
        <div class="prefix-filter">
          <div style="margin-bottom: 10px;">{{ t('mustNotContain') }}</div>
          <el-input-tag style="margin-bottom: 10px;" v-model="emailPrefixFilter"  />
        </div>
        <el-button type="primary" style="width: 100%;" :loading="settingLoading" @click="saveEmailPrefix">{{ $t('save') }}</el-button>
      </el-dialog>
      <el-dialog v-model="blackFormShow" class="forward-dialog" @closed="resetBlackList">
        <template #header>
          <div class="forward-head">
            <span class="forward-set-title">{{ $t('blackList') }}</span>
            <el-tooltip effect="dark" :content="$t('blackListDesc')">
              <Icon class="warning" icon="fe:warning" width="18" height="18"/>
            </el-tooltip>
          </div>
        </template>
        <el-form>
          <el-form-item :label="t('blackFromDesc')" label-position="top">
            <el-input-tag v-model="blackListForm.blackFrom" @add-tag="banEmailAddTag"  />
          </el-form-item>
          <el-form-item :label="t('blackSubjectDesc')" label-position="top">
            <el-input-tag v-model="blackListForm.blackSubject"/>
          </el-form-item>
          <el-form-item :label="t('blackContentDesc')" label-position="top">
            <el-input-tag v-model="blackListForm.blackContent"/>
          </el-form-item>
        </el-form>
        <el-button type="primary" style="width: 100%;" :loading="settingLoading" @click="saveBlackList">{{ $t('save') }}</el-button>
      </el-dialog>
      <el-dialog v-model="autoCleanShow" :title="t('autoClean')" class="forward-dialog clean-dialog" @closed="resetAutoClean">
        <el-alert :title="t('autoCleanDesc')" type="warning" :closable="false" show-icon style="margin-bottom: 14px"/>
        <el-form>
          <div v-for="scope in cleanScopes" :key="scope.key" class="clean-scope">
            <div class="clean-scope-head">
              <span>{{ t(scope.labelKey) }}</span>
              <el-switch v-model="cleanForm[scope.enabled]" :active-value="1" :inactive-value="0"/>
            </div>
            <div class="clean-scope-fields">
              <el-form-item :label="t('autoCleanDays')" label-position="top">
                <el-input-number v-model="cleanForm[scope.days]" :min="7" :max="3650" :disabled="!cleanForm[scope.enabled]" style="width: 100%"/>
              </el-form-item>
              <el-form-item :label="t('autoCleanExclude')" label-position="top">
                <el-input-tag
                    tag-type="warning"
                    :placeholder="t('autoCleanExcludeDesc')"
                    v-model="cleanForm[scope.exclude]"
                    :disabled="!cleanForm[scope.enabled]"
                    @add-tag="val => autoCleanExcludeAddTag(scope, val)"
                />
              </el-form-item>
            </div>
          </div>
          <div class="clean-scope">
            <div class="clean-scope-head"><span>{{ t('recycleBin') }}</span></div>
            <el-form-item :label="t('recycleDays')" label-position="top">
              <el-input-number v-model="cleanForm.recycleDays" :min="7" :max="3650" style="width: 100%"/>
              <div style="font-size: 12px; opacity: .7; margin-top: 4px">{{ t('recycleDaysDesc') }}</div>
            </el-form-item>
          </div>
        </el-form>
        <el-button type="primary" style="width: 100%;" :loading="settingLoading" @click="saveAutoClean">{{ $t('save') }}</el-button>
      </el-dialog>
      <el-dialog v-model="imapGatewayShow" :title="t('imapGatewaySetting')" class="forward-dialog">
        <el-alert v-if="imapGateway && !imapGateway.configured" :title="t('imapGatewayNotConfigured')"
                  type="warning" :closable="false" show-icon style="margin-bottom: 14px"/>
        <el-alert v-else-if="imapGateway && !imapGateway.online" :title="t('imapGatewayOffline')"
                  type="warning" :closable="false" show-icon style="margin-bottom: 14px"/>
        <el-form>
          <el-form-item :label="t('imapGatewayDomain')" label-position="top">
            <el-input v-model="imapGatewayDomainInput" :placeholder="t('imapGatewayDomainPlaceholder')" clearable/>
            <div style="font-size: 12px; opacity: .7; margin-top: 4px; line-height: 1.6">{{ t('imapGatewayDomainDesc') }}</div>
          </el-form-item>
          <el-form-item :label="t('imapGatewayStatus')" label-position="top">
            <div class="imap-gw-status">
              <span>{{ imapGatewayStatusText }}</span>
              <span v-if="imapGateway?.version">· {{ t('imapGatewayVersion') }} {{ imapGateway.version }}</span>
              <span v-if="imapGateway && imapGateway.certDays >= 0">· {{ t('imapCertDays', {days: imapGateway.certDays}) }}</span>
              <span v-if="imapGateway?.hbTime">· {{ t('imapLastHeartbeat') }} {{ formatImapUtc(imapGateway.hbTime) }}</span>
            </div>
          </el-form-item>
          <el-form-item :label="t('imapInstallCommand')" label-position="top">
            <el-input type="textarea" :rows="3" readonly :model-value="imapInstallCommand"/>
            <div style="font-size: 12px; opacity: .7; margin-top: 4px; line-height: 1.6">{{ t('imapInstallDesc') }}</div>
          </el-form-item>
        </el-form>
        <div style="display: flex; gap: 10px">
          <el-button @click="copyImapInstallCommand">{{ t('imapCopy') }}</el-button>
          <el-button type="primary" style="flex: 1" :loading="settingLoading" @click="saveImapGatewayDomain">{{ t('save') }}</el-button>
        </div>
      </el-dialog>
      <el-dialog v-model="aiCodeFilterShow" class="forward-dialog" @closed="resetAiCodeFilter">
        <template #header>
          <div class="forward-head">
            <span class="forward-set-title">{{ $t('codeRecognitionRules') }}</span>
            <el-tooltip effect="dark" :content="$t('codeRecognitionRulesDesc')">
              <Icon class="warning" icon="fe:warning" width="18" height="18"/>
            </el-tooltip>
          </div>
        </template>
        <el-form>
          <el-form-item :label="t('senderRules')" label-position="top">
            <el-input-tag v-model="aiCodeFilter" @add-tag="aiCodeFilterAddTag"/>
          </el-form-item>
        </el-form>
        <el-button type="primary" style="width: 100%;" :loading="settingLoading" @click="saveAiCodeFilter">{{ $t('save') }}</el-button>
      </el-dialog>
    </el-scrollbar>
      </div>
    </div>
  </div>
</template>

<script setup>
import {computed, defineOptions, nextTick, reactive, ref, watch} from "vue";
import {useRoute} from "vue-router";
import {hasPerm} from "@/perm/perm.js";
import UserList from "@/views/user/index.vue";
import RoleList from "@/views/role/index.vue";
import RegKeyList from "@/views/reg-key/index.vue";
import {deleteBackground, setBackground, setBlackList, settingQuery, settingSet, tgStatus, tgDetectChatId, tgTest, tgBroadcast, tgInstallWebhook, tgUninstallWebhook, imapGateway as imapGatewayQuery, webdavQuery, webdavSave, webdavTest} from "@/request/setting.js";
import {useSettingStore} from "@/store/setting.js";
import {useUiStore} from "@/store/ui.js";
import {useUserStore} from "@/store/user.js";
import {useAccountStore} from "@/store/account.js";
import {Icon} from "@iconify/vue";
import {cvtR2Url, toOssDomain} from "@/utils/convert.js";
import {storeToRefs} from "pinia";
import {debounce} from 'lodash-es'
import {isDomain, isEmail, isIpUrl} from "@/utils/verify-utils.js";
import loading from "@/components/loading/index.vue";
import ThemeSelector from "@/components/theme-selector/index.vue";
import ProviderSetting from "@/views/sys-setting/provider-setting.vue";
import {getTextWidth} from "@/utils/text.js";
import {fileToBase64} from "@/utils/file-utils.js"
import {useI18n} from 'vue-i18n';
import axios from "axios";

defineOptions({
  name: 'sys-setting'
})

const currentVersion = 'v3.6.1'
const hasUpdate = ref(false)
let getUpdateErrorCount = 1;
const {t, locale} = useI18n();
const firstLoading = ref(true)
// 系统设置左侧二级导航（方案1整合）
const allSettingGroups = [
  {key: 'basic', labelKey: 'websiteSetting', icon: 'lucide:settings', perm: 'setting:query'},
  {key: 'appearance', labelKey: 'customization', icon: 'lucide:palette', perm: 'setting:query'},
  {key: 'mail', labelKey: 'emailSetting', icon: 'lucide:mail', perm: 'setting:query'},
  {key: 'providers', labelKey: 'sendProviders', icon: 'lucide:send', perm: 'setting:query'},
  {key: 'push', labelKey: 'emailPush', icon: 'lucide:bell', perm: 'setting:query'},
  {key: 'oss', labelKey: 'oss', icon: 'lucide:database', perm: 'setting:query'},
  {key: 'security', labelKey: 'securityLogin', icon: 'lucide:shield', perm: 'setting:query'},
  {key: 'users', labelKey: 'allUsers', icon: 'lucide:users', perm: 'user:query'},
  {key: 'permissions', labelKey: 'permissions', icon: 'lucide:shield-check', perm: 'role:query'},
  {key: 'regkey', labelKey: 'inviteCode', icon: 'lucide:key-round', perm: 'reg-key:query'},
  {key: 'notice', labelKey: 'noticeTitle', icon: 'lucide:megaphone', perm: 'setting:query'},
]
const settingGroups = computed(() => allSettingGroups.filter(g => hasPerm(g.perm)))
// C11：无 setting:set 时写控件隐藏（只读查看），与后端权限对齐
const canWriteSetting = computed(() => hasPerm('setting:set'))
const route = useRoute()
const activeGroup = ref(settingGroups.value.some(g => g.key === route.query.group)
    ? route.query.group : (settingGroups.value[0]?.key || 'basic'))
watch(() => route.query.group, group => {
  if (group && settingGroups.value.some(g => g.key === group)) activeGroup.value = group
})
const settingSearch = ref('')
// 搜索索引：关键词 -> 分组（命中后切组并高亮对应行）
const settingSearchIndex = [
  {group: 'basic', keys: ['websiteReg','loginDomain','regKey','addAccount','multipleEmail','syncDelete','emailPrefix']},
  {group: 'appearance', keys: ['customization','websiteTitle','themeStyle','loginBoxOpacity','loginBackground']},
  {group: 'mail', keys: ['receiveEmail','autoRefresh','sendEmail','noRecipientTitle','cloudflareEmailSending','blackList','autoClean','recycleBin','recycleDays','imapGatewaySetting','imapGatewayDomain','thirdPartyClient']},
  {group: 'providers', keys: ['sendProviders','aggregation','resendToken','providerApiKey']},
  {group: 'push', keys: ['emailPush','tgBot','otherEmail','webhook','forwardingRules']},
  {group: 'oss', keys: ['oss','s3Configuration','storageType','webdavConfiguration','attStorageType']},
  {group: 'security', keys: ['securityLogin','turnstileSetting','signUpVerification','loginVerification','addEmailVerification','codeRecognition','oauthLogin']},
  {group: 'users', keys: ['allUsers']},
  {group: 'permissions', keys: ['permissions']},
  {group: 'regkey', keys: ['inviteCode']},
  {group: 'notice', keys: ['noticeTitle','noticePopup','popUp','about','version','community','support','help']},
]
let searchHighlightTimer = null
function onSettingSearch(value) {
  const q = (value || '').trim().toLowerCase()
  if (!q) return
  const extra = {token: 'providers', api: 'providers', resend: 'providers', plunk: 'providers', ahasend: 'providers', '发信渠道': 'providers', '聚合': 'providers', '主题': 'appearance', theme: 'appearance', oauth: 'security', turnstile: 'security', ai: 'security', s3: 'oss', r2: 'oss', webdav: 'oss', '附件存储': 'oss', telegram: 'push', tg: 'push', '用户': 'users', user: 'users', '权限': 'permissions', role: 'permissions', '注册密钥': 'regkey', '密钥': 'regkey', invite: 'regkey', imap: 'mail', smtp: 'mail', '网关': 'mail', gateway: 'mail'}
  let group = extra[q]
  if (!group) {
    for (const entry of settingSearchIndex) {
      if (entry.keys.some(k => t(k).toLowerCase().includes(q) || k.toLowerCase().includes(q))) { group = entry.group; break }
    }
  }
  if (!group || !settingGroups.value.some(g => g.key === group)) return
  activeGroup.value = group
  nextTick(() => {
    const rows = document.querySelectorAll('.sys-wrap .setting-item, .sys-wrap .concerning-item')
    for (const row of rows) {
      if (row.offsetParent !== null && row.textContent.toLowerCase().includes(q)) {
        row.scrollIntoView({block: 'center', behavior: 'smooth'})
        row.classList.add('setting-highlight')
        clearTimeout(searchHighlightTimer)
        searchHighlightTimer = setTimeout(() => row.classList.remove('setting-highlight'), 1800)
        break
      }
    }
  })
}
const settingReady = ref(false)
const backgroundImage = ref('')
const localUpShow = ref(false)
const accountStore = useAccountStore();
const userStore = useUserStore();
const editTitleShow = ref(false)
const blackFormShow = ref(false)
const autoCleanShow = ref(false)
const aiCodeFilterShow = ref(false)
const turnstileShow = ref(false)
const tgSettingShow = ref(false)
const noticePopupShow = ref(false)
const thirdEmailShow = ref(false)
const webhookShow = ref(false)
const forwardRulesShow = ref(false)
const emailPrefixShow = ref(false)
const settingStore = useSettingStore();
const uiStore = useUiStore();
const {settings: setting} = storeToRefs(settingStore);
const editTitle = ref('')
const settingLoading = ref(false)
const clearS3Loading = ref(false)
const loginOpacity = ref(0)
const minEmailPrefix = ref(0)
const emailPrefixFilter = ref([])
const cleanScopes = [
  {key: 'sent', labelKey: 'autoCleanSent', enabled: 'cleanSentEnabled', days: 'cleanSentDays', exclude: 'cleanSentExclude', defaultDays: 365},
  {key: 'inbox', labelKey: 'autoCleanInbox', enabled: 'cleanInboxEnabled', days: 'cleanInboxDays', exclude: 'cleanInboxExclude', defaultDays: 365},
  {key: 'spam', labelKey: 'autoCleanSpam', enabled: 'cleanSpamEnabled', days: 'cleanSpamDays', exclude: 'cleanSpamExclude', defaultDays: 30},
  {key: 'noone', labelKey: 'autoCleanNoone', enabled: 'cleanNooneEnabled', days: 'cleanNooneDays', exclude: 'cleanNooneExclude', defaultDays: 30},
]
const cleanForm = reactive({})
const autoCleanEnabledCount = computed(() => cleanScopes.filter(scope => Number(setting.value[scope.enabled]) === 1).length)
// 批次 A：IMAP/SMTP 网关（邮箱设置组）
function onProvidersChanged(data) { setting.value.aggregationEnabled = data.aggregationEnabled }
const imapGatewayShow = ref(false)
const imapGateway = ref(null)
const imapGatewayDomainInput = ref('')
const imapGatewayStatusText = computed(() => {
  const gw = imapGateway.value
  const domain = gw?.gatewayDomain || setting.value.imapGatewayDomain || ''
  if (!domain) return t('imapGatewayNotConfiguredShort')
  if (gw?.online) return `${t('imapGatewayOnline')} · ${domain}`
  return `${t('imapGatewayOfflineShort')} · ${domain}`
})
const imapInstallCommand = computed(() => {
  const domain = (imapGatewayDomainInput.value || '').trim() || 'imap.ciceng.org'
  const origin = window.location.origin
  const hbKey = imapGateway.value?.hbKey || ''
  return `curl -fsSL https://raw.githubusercontent.com/fuofox/cloud-mail-imap/main/install.sh | sudo bash -s -- --worker ${origin} --domain ${domain} --hb-url ${origin} --hb-key ${hbKey}`
})
function formatImapUtc(v) {
  if (!v) return ''
  const d = new Date(String(v).replace(' ', 'T') + 'Z')
  return isNaN(d) ? v : d.toLocaleString()
}
function loadImapGateway() {
  return imapGatewayQuery().then(data => {
    imapGateway.value = data
    imapGatewayDomainInput.value = data.gatewayDomain || ''
    setting.value.imapGatewayDomain = data.gatewayDomain || ''
  }).catch(() => {})
}
function openImapGateway() {
  imapGatewayShow.value = true
  loadImapGateway()
}
function saveImapGatewayDomain() {
  editSetting({imapGatewayDomain: imapGatewayDomainInput.value.trim()})
}
async function copyImapInstallCommand() {
  try {
    await navigator.clipboard.writeText(imapInstallCommand.value)
    ElMessage({message: t('imapCopied'), type: 'success', plain: true})
  } catch (e) { /* 剪贴板不可用时可手动复制 */ }
}
const backgroundUrl = ref('')
let backgroundFile = {}
const showSetBackground = ref(false)
let regVerifyCount = ref(1)
const loginVerifyCount = ref(1)
let addVerifyCount = ref(1)
let backup = '{}'
const addS3Show = ref(false)
const webdavShow = ref(false)
const webdavSaving = ref(false)
const webdavTesting = ref(false)
const webdavSteps = ref([])
const webdav = reactive({
  enabled: 0, backend: 'default', url: '', username: '', password: '',
  passwordMask: '', root: 'cloud-mail-attachments', allowPrivate: 0
})

const webdavSavedUrl = ref('')
function openWebdav() {
  webdavSteps.value = []
  webdavQuery().then(data => {
    Object.assign(webdav, data, {password: ''})
    webdavSavedUrl.value = data.url || ''
    webdavShow.value = true
  }).catch(() => {})
}

function webdavForm() {
  return {
    enabled: webdav.enabled, backend: webdav.backend, url: webdav.url,
    username: webdav.username, password: webdav.password,
    root: webdav.root, allowPrivate: webdav.allowPrivate
  }
}

function testWebdav() {
  webdavTesting.value = true
  webdavTest(webdavForm()).then(data => {
    webdavSteps.value = data.steps || []
    ElMessage({message: data.ok ? t('webdavTestOk') : t('webdavTestFail'),
      type: data.ok ? 'success' : 'warning', plain: true})
  }).catch(() => {}).finally(() => { webdavTesting.value = false })
}

async function saveWebdav() {
  // D7：换主机须重新输入密码 + 二次确认
  const originOf = (u) => { try { return new URL(u).origin } catch { return '' } }
  const hostChanged = webdavSavedUrl.value && webdav.url
    && originOf(webdavSavedUrl.value) !== originOf(webdav.url)
  let confirmHostChange = false
  if (hostChanged) {
    if (!webdav.password) {
      ElMessage({message: t('webdavHostChangePwd'), type: 'warning', plain: true})
      return
    }
    try {
      await ElMessageBox.confirm(t('webdavHostChangeConfirm'), t('webdavConfiguration'),
        {type: 'warning'})
      confirmHostChange = true
    } catch { return }
  }
  webdavSaving.value = true
  webdavSave({...webdavForm(), confirmHostChange}).then(data => {
    Object.assign(webdav, data, {password: ''})
    webdavSavedUrl.value = data.url || ''
    ElMessage({message: t('webdavSaved'), type: 'success', plain: true})
    getSettings()
  }).catch(() => {}).finally(() => { webdavSaving.value = false })
}
const addVerifyCountShow = ref(false)
const regVerifyCountShow = ref(false)
const loginVerifyCountShow = ref(false)
const turnstileForm = reactive({
  siteKey: '',
  secretKey: ''
})

const oauthPlatforms = [
  { key: 'google', label: 'Google', icon: 'devicon:google', iconType: 'iconify' },
]
const oauthSettingShow = ref(false)
const oauthForm = reactive({
  key: '',
  label: '',
  clientId: '',
  clientSecret: '',
  switch: 1,
})

const s3 = reactive({
  bucket: '',
  endpoint: '',
  region: '',
  s3AccessKey: '',
  s3SecretKey: '',
  forcePathStyle: 1
})

const noticeForm = reactive({
  noticeTitle: '',
  noticeContent: '',
  noticeType: '',
  noticeDuration: '',
  noticePosition: '',
  noticeOffset: 0,
  notice: 0,
  noticeWidth: 0
})

const regKeyOptions = computed(() => [
  {label: t('enable'), value: 0},
  {label: t('disable'), value: 1},
  {label: t('optional'), value: 2},
])

const blackListForm = ref({
  blackSubject: [],
  blackContent: [],
  blackFrom: []
})
const aiCodeFilter = ref([])

const tgChatId = ref([])
const customDomain = ref('')
const tgBotStatus = ref(0)
const tgBotToken = ref('')
const forwardEmail = ref([])
const forwardStatus = ref(0)
const webhookUrl = ref('')
const webhookStatus = ref(1)
const webhookRetry = ref(0)
const webhookFullPayload = ref(0)
const webhookSecret = ref('')
const webhookFormatShow = ref(false)
const webhookPayloadExample = `{
  "emailId": 1,
  "sendEmail": "hello@example.com",
  "sendName": "hello",
  "toEmail": "admin@example.com",
  "toName": "admin",
  "subject": "hello",
  "createTime": "2026-01-01 00:00:00"
}`
const ruleType = ref(0)
const ruleEmail = ref([])
const tgMsgFrom = ref('')
const tgMsgTo = ref('')
const tgMsgText = ref('')
const tgPushNormal = ref(1)
const tgPushNoone = ref(1)
const tgPushSpam = ref(0)
const tgBroadcastText = ref('')
const tgActionLoading = ref(false)
const tgStatusInfo = ref({botUsername: '', webhookInstalled: false, lastError: ''})

const tgMsgFromOption = [{label: t('show'), value: 'show'}, {label: t('hide'), value: 'hide'}, {label: t('onlyName'), value:'only-name'}]
const tgMsgToOption = [{label: t('show'), value: 'show'}, {label: t('hide'), value: 'hide'}]
const tgMsgTextOption = [{label: t('show'), value: 'show'}, {label: t('hide'), value: 'hide'}]
const tgMsgLabelWidth = computed(() => locale.value === 'en' ? '120px' : '100px');

getSettings()
getUpdate()

function maskSiteKey(value) {
  return value ? `${String(value).slice(0, 6)}******` : ''
}

function getSettings() {
  settingReady.value = false
  settingQuery().then(settingData => {
    setting.value = settingData
    settingStore.domainList = settingData.domainList;
    loginOpacity.value = setting.value.loginOpacity
    minEmailPrefix.value = setting.value.minEmailPrefix
    firstLoading.value = false
    backgroundUrl.value = setting.value.background?.startsWith('http') ? setting.value.background : ''
    editTitle.value = setting.value.title
    addVerifyCount.value = setting.value.addVerifyCount
    regVerifyCount.value = setting.value.regVerifyCount
    loginVerifyCount.value = setting.value.loginVerifyCount
    resetNoticeForm()
    resetAddS3Form()
    resetEmailPrefix()
    resetBlackList()
    resetAiCodeFilter()
    loadImapGateway()
    nextTick(() => {
      settingReady.value = true
    })
  })
}


function openNoticePopup() {
  uiStore.showNotice()
}

function openAddVerifyCount() {
  if (settingLoading.value) return
  addVerifyCountShow.value = true
}

function openRegVerifyCount() {
  if (settingLoading.value) return
  regVerifyCountShow.value = true
}

function openLoginVerifyCount() {
  if (settingLoading.value) return
  loginVerifyCountShow.value = true
}

function resetAddS3Form() {
  s3.bucket = setting.value.bucket
  s3.endpoint = setting.value.endpoint
  s3.region = setting.value.region
  s3.s3AccessKey = ''
  s3.s3SecretKey = ''
  s3.forcePathStyle = setting.value.forcePathStyle
}

function getUpdate() {
  if (getUpdateErrorCount > 5 || !getUpdateErrorCount) return
  axios.get('https://api.github.com/repos/maillab/cloud-mail/releases/latest').then(({data}) => {
    hasUpdate.value = data.name !== currentVersion
    getUpdateErrorCount = 0
  }).catch(e => {
    getUpdateErrorCount++
    setTimeout(() => {
      getUpdate()
    }, 2000)
    console.error('检查更新失败：', e)
  })
}

function saveAddVerifyCount() {
  if (!addVerifyCount.value) {
    addVerifyCount.value = 1
  }
  editSetting({addVerifyCount: addVerifyCount.value})
}

function saveRegVerifyCount() {
  if (!regVerifyCount.value) {
    regVerifyCount.value = 1
  }
  editSetting({regVerifyCount: regVerifyCount.value})
}

function saveLoginVerifyCount() {
  editSetting({loginVerifyCount: loginVerifyCount.value || 1})
}

const compareByLengthAndUpperCase = (a, b, key) => {
  const getUpperCaseCount = (str) => (str.match(/[A-Z]/g) || []).length;
  if (a[key].length === b[key].length) {
    return getUpperCaseCount(a[key]) > getUpperCaseCount(b[key]) ? a : b;
  }
  return a[key].length > b[key].length ? a : b;
};


function closedSetBackground() {
  backgroundImage.value = ''
  localUpShow.value = false
  backgroundUrl.value = setting.value.background?.startsWith('http') ? setting.value.background : ''
}

function openTgSetting() {
  tgBotStatus.value = setting.value.tgBotStatus
  tgBotToken.value = ''
  customDomain.value = setting.value.customDomain
  tgMsgFrom.value = setting.value.tgMsgFrom
  tgMsgText.value = setting.value.tgMsgText
  tgMsgTo.value = setting.value.tgMsgTo
  tgPushNormal.value = setting.value.tgPushNormal ?? 1
  tgPushNoone.value = setting.value.tgPushNoone ?? 1
  tgPushSpam.value = setting.value.tgPushSpam ?? 0
  tgBroadcastText.value = ''
  loadTgStatus()
  tgChatId.value = []
  if (setting.value.tgChatId) {
    const list = setting.value.tgChatId.split(',')
    tgChatId.value.push(...list)
  }
  tgSettingShow.value = true
}

function openNoticePopupSetting() {
  noticePopupShow.value = true
}

function resetNoticeForm() {
  noticeForm.notice = setting.value.notice
  noticeForm.noticeContent = setting.value.noticeContent
  noticeForm.noticeDuration = setting.value.noticeDuration
  noticeForm.noticeTitle = setting.value.noticeTitle
  noticeForm.noticePosition = setting.value.noticePosition
  noticeForm.noticeType = setting.value.noticeType
  noticeForm.noticeOffset = setting.value.noticeOffset
  noticeForm.noticeWidth = setting.value.noticeWidth
}

function saveNoticePopup() {
  noticeForm.noticeOffset = noticeForm.noticeOffset || 0
  noticeForm.noticeWidth = noticeForm.noticeWidth || 0
  noticeForm.noticeDuration = noticeForm.noticeDuration || 0
  editSetting({...noticeForm})
}

function previewNoticePopup() {
  uiStore.previewNotice({...noticeForm})
}

function openThirdEmailSetting() {
  forwardEmail.value = []
  forwardStatus.value = setting.value.forwardStatus
  if (setting.value.forwardEmail) {
    const list = setting.value.forwardEmail.split(',')
    forwardEmail.value.push(...list)
  }
  thirdEmailShow.value = true
}

function openWebhookSetting() {
  webhookStatus.value = setting.value.webhookStatus
  webhookUrl.value = setting.value.webhookUrl || ''
  webhookRetry.value = setting.value.webhookRetry ?? 0
  webhookFullPayload.value = setting.value.webhookFullPayload ?? 0
  webhookSecret.value = setting.value.webhookSecret || ''
  webhookShow.value = true
}

function openEmailPrefix() {
  emailPrefixShow.value = true
}

function openAutoClean() {
  resetAutoClean()
  autoCleanShow.value = true
}

function openForwardRules() {
  ruleType.value = setting.value.ruleType
  ruleEmail.value = []
  if (setting.value.ruleEmail) {
    const list = setting.value.ruleEmail.split(',')
    ruleEmail.value.push(...list)
  }
  forwardRulesShow.value = true
}

function emailAddTag(val) {
  const emails = Array.from(new Set(
      val.split(/[,，]/).map(item => item.trim()).filter(item => item)
  ));

  forwardEmail.value.splice(forwardEmail.value.length - 1, 1)

  emails.forEach(email => {
    if (isEmail(email) && !forwardEmail.value.includes(email)) {
      forwardEmail.value.push(email)
    }
  })
}

function ruleEmailAddTag(val) {
  const emails = Array.from(new Set(
      val.split(/[,，]/).map(item => item.trim()).filter(item => item)
  ));

  ruleEmail.value.splice(ruleEmail.value.length - 1, 1)

  emails.forEach(email => {
    if (isEmail(email) && !ruleEmail.value.includes(email)) {
      ruleEmail.value.push(email)
    }
  })
}

function addChatTag(val) {

  const chatIds = Array.from(new Set(
      val.split(/[,，]/).map(item => item.trim()).filter(item => item)
  ));

  tgChatId.value.splice(tgChatId.value.length - 1, 1)

  chatIds.forEach(id => {
    if (!isNaN(Number(id))) {
      tgChatId.value.push(id)
    }
  })
}

function clearS3() {

  const form = {
    bucket: '',
    endpoint: '',
    region: '',
    s3AccessKey: '',
    s3SecretKey: '',
    forcePathStyle: 1
  }
  clearS3Loading.value = true
  editSetting(form)
}

function saveS3() {

  const form = {
    bucket: s3.bucket,
    endpoint: s3.endpoint,
    region: s3.region,
    forcePathStyle: s3.forcePathStyle
  }

  if (s3.s3AccessKey) form.s3AccessKey = s3.s3AccessKey
  if (s3.s3SecretKey) form.s3SecretKey = s3.s3SecretKey

  editSetting(form)
}

function tgBotSave() {
  const form = {
    customDomain: customDomain.value,
    tgBotStatus: tgBotStatus.value,
    tgChatId: tgChatId.value + '',
    tgMsgFrom: tgMsgFrom.value,
    tgMsgText: tgMsgText.value,
    tgMsgTo: tgMsgTo.value,
    tgPushNormal: tgPushNormal.value,
    tgPushNoone: tgPushNoone.value,
    tgPushSpam: tgPushSpam.value
  }
  if (tgBotToken.value) form.tgBotToken = tgBotToken.value
  editSetting(form)
}

function loadTgStatus() {
  tgStatus().then(data => { tgStatusInfo.value = data }).catch(() => {})
}

function tgAction(fn, successMsg) {
  tgActionLoading.value = true
  fn().then(data => {
    tgActionLoading.value = false
    ElMessage({message: successMsg, type: 'success', plain: true})
    loadTgStatus()
    return data
  }).catch(() => { tgActionLoading.value = false })
}

function tgDetect() {
  tgActionLoading.value = true
  tgDetectChatId().then(data => {
    tgActionLoading.value = false
    if (data?.chatId && !tgChatId.value.includes(data.chatId)) tgChatId.value.push(data.chatId)
    ElMessage({message: 'Chat ID: ' + data.chatId, type: 'success', plain: true})
  }).catch(() => { tgActionLoading.value = false })
}

function tgTestSend() { tgAction(() => tgTest(), t('saveSuccessMsg')) }
function tgInstall() { tgAction(() => tgInstallWebhook(window.location.origin), t('saveSuccessMsg')) }
function tgUninstall() { tgAction(() => tgUninstallWebhook(), t('saveSuccessMsg')) }
function tgBroadcastSend() {
  if (!tgBroadcastText.value.trim()) return
  tgAction(() => tgBroadcast(tgBroadcastText.value).then(data => { tgBroadcastText.value = ''; return data }), t('saveSuccessMsg'))
}

function forwardEmailSave() {
  const form = {
    forwardStatus: forwardStatus.value,
    forwardEmail: forwardEmail.value + ''
  }
  editSetting(form)
}

function webhookSave() {
  let retry = Number(webhookRetry.value)
  if (isNaN(retry) || retry < 0) {
    retry = 0
  }
  const url = toOssDomain(webhookUrl.value.trim())
  if (isIpUrl(url)) {
    ElMessage({
      message: t('webhookIpNotSupported'),
      type: 'warning',
      plain: true
    })
    return
  }
  const form = {
    webhookStatus: webhookStatus.value,
    webhookUrl: url,
    webhookRetry: retry,
    webhookFullPayload: webhookFullPayload.value
  }
  // 掩码不回写：仍为掩码时不发送，保留原密钥；清空发送空值清除
  if (!webhookSecret.value.includes('******')) {
    form.webhookSecret = webhookSecret.value.trim()
  }
  editSetting(form)
}


function ruleEmailSave() {
  const form = {
    ruleEmail: ruleEmail.value + '',
    ruleType: ruleType.value
  }
  editSetting(form)
}

function doOpacityChange() {
  if (!settingReady.value) return
  const form = {}
  form.loginOpacity = loginOpacity.value
  editSetting(form, true)
}

function resetEmailPrefix() {
  minEmailPrefix.value = setting.value.minEmailPrefix
  emailPrefixFilter.value = setting.value.emailPrefixFilter
}

function resetBlackList() {
  blackListForm.value.blackFrom = setting.value.blackFrom ? setting.value.blackFrom.split(',') : []
  blackListForm.value.blackContent = setting.value.blackContent ? setting.value.blackContent.split(',') : []
  blackListForm.value.blackSubject = setting.value.blackSubject ? setting.value.blackSubject.split(',') : []
}

function resetAutoClean() {
  cleanForm.recycleDays = setting.value.recycleDays ?? 30
  for (const scope of cleanScopes) {
    cleanForm[scope.enabled] = Number(setting.value[scope.enabled]) === 1 ? 1 : 0
    cleanForm[scope.days] = setting.value[scope.days] ?? scope.defaultDays
    cleanForm[scope.exclude] = setting.value[scope.exclude]
        ? setting.value[scope.exclude].split(',').filter(Boolean)
        : []
  }
}

function resetAiCodeFilter() {
  aiCodeFilter.value = setting.value.aiCodeFilter ? setting.value.aiCodeFilter.split(',') : []
}

function saveEmailPrefix() {
  const form = {}
  form.minEmailPrefix = minEmailPrefix.value
  form.emailPrefixFilter = emailPrefixFilter.value
  editSetting(form, true)
}

async function saveAutoClean() {
  const form = {recycleDays: cleanForm.recycleDays ?? 30}
  let anyEnabled = false
  for (const scope of cleanScopes) {
    form[scope.enabled] = Number(cleanForm[scope.enabled]) === 1 ? 1 : 0
    form[scope.days] = cleanForm[scope.days] ?? scope.defaultDays
    form[scope.exclude] = (cleanForm[scope.exclude] || []).join(',')
    if (form[scope.enabled]) anyEnabled = true
  }
  if (anyEnabled) {
    try {
      await ElMessageBox.confirm(t('autoCleanConfirm'), t('autoClean'), {type: 'warning'})
    } catch {
      return
    }
  }
  editSetting(form, true)
}

function saveAiCodeFilter() {
  editSetting({aiCodeFilter: aiCodeFilter.value + ''})
}

const opacityChange = debounce(doOpacityChange, 1000, {
  leading: false,
  trailing: true
})

function saveBlackList() {

  let form = {
    blackContent: blackListForm.value.blackContent + '',
    blackSubject: blackListForm.value.blackSubject + '',
    blackFrom: blackListForm.value.blackFrom + ''
  }

  settingLoading.value = true

  setBlackList(form).then(() => {
    getSettings()
    ElMessage({
      message: t('setSuccess'),
      type: "success",
      plain: true
    })
    blackFormShow.value = false;
  }).finally(() => {
    settingLoading.value = false;
  })
}

function banEmailAddTag(val) {
  const emails = Array.from(new Set(
      val.split(/[,，]/).map(item => item.trim()).filter(item => item)
  ));

  blackListForm.value.blackFrom.splice(blackListForm.value.blackFrom.length - 1, 1)

  emails.forEach(email => {
    if ((isEmail(email) || isDomain(email)) && !blackListForm.value.blackFrom.includes(email)) {
      blackListForm.value.blackFrom.push(email)
    }
  })
}

function autoCleanExcludeAddTag(scope, val) {
  const emails = Array.from(new Set(
      val.split(/[,，]/).map(item => item.trim().toLowerCase()).filter(item => item)
  ));
  const list = cleanForm[scope.exclude] || []
  list.splice(list.length - 1, 1)
  emails.forEach(email => {
    if (isEmail(email) && !list.includes(email)) list.push(email)
  })
  cleanForm[scope.exclude] = list
}

function aiCodeFilterAddTag(val) {
  const emails = Array.from(new Set(
      val.split(/[,，]/).map(item => item.trim()).filter(item => item)
  ));

  aiCodeFilter.value.splice(aiCodeFilter.value.length - 1, 1)

  emails.forEach(email => {
    if ((isEmail(email) || isDomain(email)) && !aiCodeFilter.value.includes(email)) {
      aiCodeFilter.value.push(email)
    }
  })
}


function delBackground() {
  ElMessageBox.confirm(t('delBackgroundConfirm'), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => {
    deleteBackground().then(() => {
      backgroundUrl.value = ''
      setting.value.background = null
      ElMessage({
        message: t('delSuccessMsg'),
        type: "success",
        plain: true
      })
    })
  })
}

function clearMaskedSecret(which) {
  // 聚焦时清掉掩码，避免新密钥拼在掩码后面被后端当掩码剥离
  if (which === 'oauth' && oauthForm.clientSecret.includes('******')) oauthForm.clientSecret = ''
  if (which === 'webhook' && webhookSecret.value.includes('******')) webhookSecret.value = ''
}

function openOauthSetting(p) {
  oauthForm.key = p.key
  oauthForm.label = p.label
  oauthForm.clientId = setting.value[p.key + 'ClientId'] || ''
  oauthForm.clientSecret = setting.value[p.key + 'ClientSecret'] || ''
  oauthForm.switch = setting.value[p.key + 'Switch'] ?? 1
  oauthSettingShow.value = true
}

function saveOauth() {
  const form = {}
  form[oauthForm.key + 'ClientId'] = oauthForm.clientId
  // 掩码不回写：未改动（仍为掩码）时不发送该字段，保留原密钥；清空则发送空值清除
  if (!oauthForm.clientSecret.includes('******')) {
    form[oauthForm.key + 'ClientSecret'] = oauthForm.clientSecret
  }
  form[oauthForm.key + 'Switch'] = oauthForm.switch
  editSetting(form)
}

function saveTurnstileKey() {
  const settingForm = {}
  settingForm.siteKey = turnstileForm.siteKey
  settingForm.secretKey = turnstileForm.secretKey
  editSetting(settingForm)
}

async function saveBackground() {

  if (settingLoading.value) return

  let image = ''

  if (localUpShow.value) {
    image = await fileToBase64(backgroundFile, true);
  } else {
    if (backgroundUrl.value && !backgroundUrl.value.startsWith('http')) {
      ElMessage({
        message: t('imageLinkErrorMsg'),
        type: "error",
        plain: true
      })
      return
    }
    image = backgroundUrl.value
  }
  settingLoading.value = true

  setBackground(image).then(key => {
    setting.value.background = key
    showSetBackground.value = false
    ElMessage({
      message: t('saveSuccessMsg'),
      type: "success",
      plain: true
    })
    localUpShow.value = false
    backgroundImage.value = ''
  }).finally(() => {
    settingLoading.value = false
  })

}

function openSetBackground() {
  showSetBackground.value = true
}

function openCut() {
  const doc = document.createElement('input')
  doc.setAttribute('type', 'file')
  doc.setAttribute('accept', 'image/*')
  doc.click()
  doc.onchange = async (e) => {
    backgroundFile = e.target.files[0]
    backgroundImage.value = URL.createObjectURL(e.target.files[0])
    localUpShow.value = true
  }
}

function openBlackListForm() {
  blackFormShow.value = true
}

function openAiCodeFilter() {
  aiCodeFilterShow.value = true
}

function backupSetting() {
  const settingForm = {...setting.value}
  delete settingForm.resendTokens
  delete settingForm.siteKey
  delete settingForm.secretKey
  backup = JSON.stringify(setting.value)
}

function beforeChange() {
  if (!settingReady.value || settingLoading.value) return false
  backupSetting()
  return true
}

function change(e) {
  if (!settingReady.value) return
  const settingForm = {...setting.value}
  delete settingForm.siteKey
  delete settingForm.secretKey
  delete settingForm.s3AccessKey
  delete settingForm.s3SecretKey
  delete settingForm.tgBotToken
  delete settingForm.resendTokens
  delete settingForm.imapHbKey
  delete settingForm.imapHbTime
  delete settingForm.imapHbFirstTime
  delete settingForm.imapHbVersion
  delete settingForm.imapHbCertDays
  delete settingForm.imapHbDomain
  delete settingForm.imapGatewayOnline
  // 安全修复：一切 secret 掩码与派生字段不整包回写
  for (const k of ['tgWebhookSecret', 'googleClientSecret', 'webhookSecret',
    'secretKeyConfigured', 'tgBotTokenConfigured', 'tgWebhookSecretConfigured',
    'googleClientSecretConfigured', 's3AccessKeyConfigured', 's3SecretKeyConfigured',
    'webhookSecretConfigured', 'imapHbKeyConfigured', 'domainList', 'projectLink',
    'hasR2', 'hasCfEmail', 'storageType', 'attStorageType', 'aggregationEnabled',
    'regVerifyOpen', 'addVerifyOpen', 'loginVerifyOpen', 'r2Domain', 'tgWebhookUrl']) {
    delete settingForm[k]
  }
  editSetting(settingForm, false)
}

function changeField(key, value) {
  if (!settingReady.value || settingLoading.value) return
  setting.value[key] = value
  editSetting({[key]: value}, false)
}

function saveTitle() {
  editSetting({title: editTitle.value})
}

function jump(href) {
  const doc = document.createElement('a')
  doc.href = href
  doc.target = '_blank'
  doc.click()
}

function editSetting(settingForm, refreshStatus = true) {
  if (settingLoading.value) return
  settingLoading.value = true

  settingSet(settingForm).then(() => {
    settingLoading.value = false
    ElMessage({
      message: t('saveSuccessMsg'),
      type: "success",
      plain: true
    })
    if (setting.value.manyEmail === 1) {
      accountStore.currentAccountId = userStore.user.account.accountId;
    }
    if (refreshStatus) {
      getSettings()
    }
    editTitleShow.value = false
    turnstileShow.value = false
    tgSettingShow.value = false
    thirdEmailShow.value = false
    webhookShow.value = false
    forwardRulesShow.value = false
    addVerifyCountShow.value = false
    regVerifyCountShow.value = false
    loginVerifyCountShow.value = false
    noticePopupShow.value = false
    addS3Show.value = false
    emailPrefixShow.value = false
    aiCodeFilterShow.value = false
    autoCleanShow.value = false
    oauthSettingShow.value = false
    if (imapGatewayShow.value) loadImapGateway()
  }).catch((e) => {
    loginOpacity.value = setting.value.loginOpacity
    setting.value = {...setting.value, ...JSON.parse(backup)}
  }).finally(() => {
    settingLoading.value = false
    clearS3Loading.value = false
  })
}
</script>

<style scoped lang="scss">
.settings-container {
  height: 100%;
  overflow: hidden;
  background: var(--settings-page-background) !important;
  position: relative;

  .loading {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100%;
    z-index: 2;
    width: 100%;
    position: absolute;
    top: 0;
    left: 0;
  }

  .loading-show {
    transition: all 200ms ease 200ms;
    opacity: 1;
  }

  .loading-hide {
    transition: var(--loading-hide-transition);
    pointer-events: none;
    opacity: 0;
  }
}

.scroll {
  width: 100%;
  min-height: 100%;

  :deep(.el-scrollbar__view) {
    height: 100%;
  }

  .scroll-body {
    min-height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
}

.card-grid {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 20px;
  gap: 20px;
  @media (max-width: 1023px) {
    gap: 15px;
    padding: 15px;
  }
}

.background {
  width: 249px;
  height: 140px;
  border-radius: 4px;
  border: 1px solid var(--light-border);
  @media (max-width: 500px) {
    width: 160px;
    height: 90px;
  }
}

.background-btn {
  display: flex;
  gap: 10px;
  flex-direction: column;
}

.bot-verify-select {
  margin-left: 10px;
}

.settings-card {
  background-color: var(--el-bg-color);
  border-radius: 6px;
  border: 1px solid var(--el-border-color);
  transition: all 300ms;
  overflow: hidden;
  max-width: 900px;
  width: 100%;
}


.card-title {
  font-size: 15px;
  font-weight: bold;
  padding: 15px 20px 12px;
  border-bottom: 1px solid var(--el-border-color);
}

.card-content {
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.setting-item {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 10px;
  font-weight: normal;

  > div:first-child {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  > div:last-child {
    display: grid;
    grid-template-columns: 1fr auto;
    justify-items: flex-end;
    font-weight: normal;
  }
}

.oauth-icon {
  width: 22px !important;
  height: 22px !important;
  min-width: 22px;
  flex-shrink: 0;
  margin-right: 2px;
}

.title-icon.warning {
  position: relative;
  top: 2px;
  cursor: pointer;
  margin-left: 2px;
}

.warning {
  margin-left: 2px;
  color: grey;
  cursor: pointer;
}

.cropper {
  border-radius: 4px;
  border: 1px solid #D4D7DE;
  height: 397px;
  width: 705px;
  @media (max-width: 767px) {
    width: calc(100vw - 60px);
    height: calc((100vw - 60px) * 9 / 16);
  }
}

.dialog-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.webhook-footer-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.webhook-format-title {
  display: inline-flex;
  align-items: center;
  cursor: pointer;
  user-select: none;
  color: var(--el-color-primary);
  font-size: 13px;
}

.webhook-format-icon {
  transition: transform 0.2s;
  &.open {
    transform: rotate(180deg);
  }
}

.notice-popup-item {
  margin-top: 15px;
}

.notice-line-item {
  margin-top: 15px;
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 15px;

  > * {
    width: 100%;
  }

  @media (max-width: 840px) {
    grid-template-columns: 1fr 1fr;
  }
  @media (max-width: 580px) {
    grid-template-columns: 1fr;
  }
}

.background-url {
  width: min(calc(100vw - 70px), 500px);
}


:deep(.el-dialog) {
  width: 400px !important;
  @media (max-width: 440px) {
    width: calc(100% - 40px) !important;
    margin-right: 20px !important;
    margin-left: 20px !important;
  }
}

:deep(.resend-table.el-dialog) {
  min-height: 300px;
  width: 500px !important;
  @media (max-width: 540px) {
    width: calc(100% - 40px) !important;
    margin-right: 20px !important;
    margin-left: 20px !important;
  }
}

:deep(.notice-popup.el-dialog) {
  min-height: 300px;
  width: 820px !important;
  @media (max-width: 860px) {
    width: calc(100% - 40px) !important;
    margin-right: 20px !important;
    margin-left: 20px !important;
  }
}

:deep(.resend-table .el-dialog__header) {
  padding-bottom: 5px;
}

:deep(.el-table__inner-wrapper:before) {
  background: var(--el-bg-color);
}

:deep(.cut-dialog.el-dialog) {
  width: fit-content !important;
  height: fit-content !important;
}


:deep(.forward-dialog.el-dialog) {
  width: 500px !important;
  @media (max-width: 540px) {
    width: calc(100% - 40px) !important;
    margin-right: 20px !important;
    margin-left: 20px !important;
  }
}

.forward-dialog {
  .forward-head {
    display: flex;
    align-items: center;

    .forward-set-title {
      top: 1px;
      padding-right: 5px;
      position: relative;
      font-size: 16px;
      font-weight: bold;;
    }
  }
}

.error-image {
  background: var(--light-ill);
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.cut-button {
  padding-top: 15px;
  width: 100%;
  display: flex;
  justify-content: space-between;

  .el-button {
    width: fit-content;
  }
}

.bot-verify {
  display: grid;
  grid-template-columns: 1fr auto;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;

  span {
    display: flex;
    align-items: center;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    min-width: 0;
  }

  .el-button {
    width: 48px;
    margin: 0 0 0 10px;
  }
}

.forward-set-body {
  display: flex;
  flex-direction: column;

  .el-switch {
    align-self: end;
  }

  > *:nth-child(-n+2) {
    margin-bottom: 15px;
  }

  .tg-msg-label {
    margin-top: 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    .el-select {
      width: v-bind(tgMsgLabelWidth);
    }
    .el-input-number {
      width: 120px;
    }
  }

  .tg-actions {
    margin-top: 12px;
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .tg-tip {
    margin-top: 8px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
    word-break: break-all;
  }

  .webhook-format pre {
    margin: 8px 0 0;
    padding: 10px;
    font-size: 12px;
    line-height: 1.5;
    overflow-x: auto;
    border-radius: 4px;
    background: var(--el-fill-color-light);
  }
}

.forward {
  span {
    display: flex;
    align-items: center;
  }

  .el-button {
    width: 48px;
    margin: 0 0 0 10px;
  }
}

.opt-button {
  width: fit-content !important;
}

.email-prefix {
  display: flex;
  justify-content: space-between;
}

.prefix-filter {
  display: flex;
  flex-direction: column;
}

.s3-button {
  display: grid;
  grid-template-columns: 80px 1fr;
  gap: 15px;

  .el-button {
    margin-left: 0;
  }
}

.r2domain {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;

  .storage-type {
    margin-right: 3px;
  }

  span {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .el-button {
    width: 48px;
    margin: 0 0 0 10px;
  }
}

.personalized {
  align-items: start;

  > div:last-child {
    display: flex;
    justify-content: end;

    .el-button {
      margin-left: 10px;
      margin-top: 0;
    }
  }
}

.dialog-input {
  margin-bottom: 15px;
}

.force-path-style {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  .force-path-style-left {
    padding-left: 2px;
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 5px;
  }
}

.concerning-item {
  display: flex;
  align-items: center;

  .community {
    display: flex;
    row-gap: 10px;
    flex-wrap: wrap;
  }

  :deep(.el-button) {
    padding: 0 10px;
    font-weight: normal;

    i {
      font-size: 22px;
    }
  }

  > span:first-child {
    font-weight: normal;
    padding-right: 20px;
    white-space: nowrap;
  }
}

.email-title {
  font-weight: normal !important;
  display: grid;
  gap: 10px;
  grid-template-columns: 1fr auto;
  align-items: center;

  span {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .el-button {
    margin-top: 0;
  }
}

.token-item {
  padding-top: 0;

  div:last-child {
    font-weight: normal;
  }
}

form .el-button {
  margin-top: 10px;
  width: 100%;
}

.el-switch {
  height: 28px;
}


:deep(.el-button--small) {
  margin-top: 2px !important;
  margin-bottom: 2px !important;
  height: 24px;
}

:deep(.el-select__wrapper) {
  min-height: 28px;
}

:deep(.clean-dialog.el-dialog) {
  width: min(720px, calc(100vw - 32px));
}
.clean-scope {
  padding: 12px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.clean-scope:last-child { border-bottom: 0; }
.clean-scope-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-weight: 600;
  margin-bottom: 8px;
}
.clean-scope-fields {
  display: grid;
  grid-template-columns: 160px 1fr;
  gap: 14px;
}
@media (max-width: 640px) {
  .clean-scope-fields { grid-template-columns: 1fr; }
}
/* C11 只读模式：隐藏写控件（开关/选择/数字/操作按钮），保留搜索/主题/外链 */
.sys-readonly .card-grid .el-switch,
.sys-readonly .card-grid .el-select,
.sys-readonly .card-grid .el-input-number,
.sys-readonly .card-grid .opt-button {
  display: none !important;
}
</style>

<style>
.el-popper.is-dark {
}

/* 系统设置二级导航布局（方案1） */
.sys-layout { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.sys-topbar { display: flex; justify-content: flex-end; padding: 14px 20px 0; }
.sys-search { width: 320px; max-width: 100%; }
.sys-wrap { flex: 1; display: flex; min-height: 0; }
.sys-subnav {
  width: 196px; flex: 0 0 auto; padding: 18px 12px;
  border-right: 1px solid var(--el-border-color);
  display: flex; flex-direction: column; gap: 2px; overflow-y: auto;
}
.sys-nav-item {
  display: flex; align-items: center; gap: 10px;
  padding: 10px 12px; border-radius: 9px; cursor: pointer;
  color: var(--el-text-color-regular); transition: background .15s, color .15s;
  white-space: nowrap;
}
.sys-nav-item:hover { background: var(--el-fill-color-light); }
.sys-nav-item.on { background: var(--el-color-primary); color: #fff; font-weight: 600; }
.sys-wrap .scroll { flex: 1; min-width: 0; }
.sys-embed { width: 100%; height: calc(100dvh - 230px); min-height: 480px; }
.setting-item.setting-highlight, .concerning-item.setting-highlight {
  background: var(--el-color-warning-light-9, #fdf6ec);
  outline: 1px solid var(--el-color-warning-light-5, #f3d19e);
  border-radius: 8px; transition: background .3s;
}
.theme-item > div:last-child { justify-items: stretch; }
@media (max-width: 820px) {
  .sys-wrap { flex-direction: column; }
  .sys-subnav {
    width: 100%; flex-direction: row; overflow-x: auto; overflow-y: hidden;
    padding: 10px 12px; border-right: 0; border-bottom: 1px solid var(--el-border-color);
  }
  .sys-search { width: 100%; }
}
</style>
