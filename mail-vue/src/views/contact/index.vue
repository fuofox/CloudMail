<template>
  <div class="cm-contacts">
    <div class="cm-contacts-head">
      <div>
        <h2>{{ $t('contacts') }}</h2>
        <p>{{ $t('contactsDesc') }}</p>
      </div>
      <el-button type="primary" @click="openEdit()">{{ $t('newContact') }}</el-button>
    </div>

    <el-input v-model="keyword" class="cm-contacts-search" clearable :placeholder="$t('contactSearch')"
              @input="onSearch">
      <template #prefix><Icon icon="lucide:search" width="16" height="16" /></template>
    </el-input>

    <div v-if="!list.length" class="cm-contacts-empty">
      <Icon icon="lucide:contact-round" width="56" height="56" />
      <h3>{{ $t('contactEmpty') }}</h3>
      <p>{{ $t('contactEmptyDesc') }}</p>
      <el-button type="primary" @click="openEdit()">{{ $t('createFirstContact') }}</el-button>
    </div>

    <div v-else class="cm-contacts-list">
      <div v-for="item in list" :key="item.contactId" class="cm-contact-card">
        <div class="cm-contact-avatar">{{ initial(item) }}</div>
        <div class="cm-contact-main">
          <div class="cm-contact-name">{{ item.name || item.email }}</div>
          <div class="cm-contact-email" v-if="item.name">{{ item.email }}</div>
        </div>
        <button class="cm-icon-btn" type="button" :title="$t('writeToContact')" @click="writeTo(item)">
          <Icon icon="lucide:mail" width="17" height="17" />
        </button>
        <button class="cm-icon-btn" type="button" :title="$t('viewHistory')" @click="historyRef?.open(item.email, item.name)">
          <Icon icon="lucide:history" width="17" height="17" />
        </button>
        <button class="cm-icon-btn" type="button" :title="$t('editContact')" @click="openEdit(item)">
          <Icon icon="lucide:pencil" width="17" height="17" />
        </button>
        <button class="cm-icon-btn cm-danger" type="button" :title="$t('delete')" @click="remove(item)">
          <Icon icon="lucide:trash-2" width="17" height="17" />
        </button>
      </div>
    </div>

    <el-dialog v-model="dialogVisible" :title="form.contactId ? $t('editContact') : $t('newContact')" width="440px">
      <el-form label-position="top">
        <el-form-item :label="$t('contactName')">
          <el-input v-model="form.name" maxlength="50" />
        </el-form-item>
        <el-form-item :label="$t('contactEmail')">
          <el-input v-model="form.email" placeholder="name@example.com" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">{{ $t('cancel') }}</el-button>
        <el-button type="primary" :loading="saving" @click="save">{{ $t('save') }}</el-button>
      </template>
    </el-dialog>

    <contactHistory ref="historyRef" />
  </div>
</template>

<script setup>
// 红尘整合第 2 批：联系人管理页（按现有三栏/卡片风格重写）
import {onMounted, reactive, ref} from "vue";
import {Icon} from "@iconify/vue";
import {useI18n} from "vue-i18n";
import {contactList, contactAdd, contactUpdate, contactDelete} from "@/request/contact.js";
import {useContactStore} from "@/store/contact.js";
import {useUiStore} from "@/store/ui.js";
import contactHistory from "@/components/contact-history/index.vue";

const {t} = useI18n();
const contactStore = useContactStore();
const uiStore = useUiStore();
const list = ref([]);
const keyword = ref('');
const dialogVisible = ref(false);
const saving = ref(false);
const historyRef = ref(null);
const form = reactive({contactId: 0, name: '', email: ''});
let searchTimer = null;

function initial(item) {
  return (item.name || item.email || '?').trim().charAt(0).toUpperCase();
}

async function load() {
  const data = await contactList(keyword.value.trim() || undefined);
  list.value = data?.list || [];
  if (!keyword.value.trim()) {
    contactStore.list = list.value;
    contactStore.loaded = true;
  }
}
onMounted(load);

function onSearch() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(load, 300);
}

function openEdit(item) {
  form.contactId = item?.contactId || 0;
  form.name = item?.name || '';
  form.email = item?.email || '';
  dialogVisible.value = true;
}

async function save() {
  saving.value = true;
  try {
    if (form.contactId) await contactUpdate({...form});
    else await contactAdd({name: form.name, email: form.email});
    ElMessage({message: t('contactSavedMsg'), type: 'success', plain: true});
    dialogVisible.value = false;
    await load();
    contactStore.fetchList(true);
  } finally { saving.value = false; }
}

async function remove(item) {
  await ElMessageBox.confirm(t('deleteContactConfirm', {name: item.name || item.email}), {type: 'warning'});
  await contactDelete(item.contactId);
  ElMessage({message: t('contactDeletedMsg'), type: 'success', plain: true});
  await load();
  contactStore.fetchList(true);
}

function writeTo(item) {
  uiStore.writerRef?.openTo(item.email);
}
</script>

<style scoped>
.cm-contacts { padding: 20px 24px; overflow-y: auto; height: 100%; box-sizing: border-box; }
.cm-contacts-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 16px; }
.cm-contacts-head h2 { margin: 0 0 4px; font-size: 20px; }
.cm-contacts-head p { margin: 0; opacity: .65; font-size: 13px; }
.cm-contacts-search { max-width: 360px; margin-bottom: 16px; }
.cm-contacts-empty { text-align: center; padding: 72px 16px; opacity: .9; }
.cm-contacts-empty h3 { margin: 14px 0 6px; }
.cm-contacts-empty p { opacity: .65; margin: 0 0 18px; font-size: 13px; }
.cm-contacts-list { display: flex; flex-direction: column; gap: 10px; }
.cm-contact-card { display: flex; align-items: center; gap: 12px; padding: 12px 16px; border: 1px solid var(--cm-border, rgba(0,0,0,.08)); border-radius: var(--cm-radius, 10px); }
.cm-contact-avatar { width: 36px; height: 36px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 600; background: rgba(59,130,246,.14); color: #3b82f6; flex-shrink: 0; }
.cm-contact-main { flex: 1; min-width: 0; }
.cm-contact-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cm-contact-email { font-size: 12.5px; opacity: .65; margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cm-icon-btn { border: 0; background: transparent; cursor: pointer; padding: 6px; color: inherit; opacity: .75; }
.cm-icon-btn:hover { opacity: 1; }
.cm-danger:hover { color: #ef4444; }
</style>
