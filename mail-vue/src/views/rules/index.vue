<template>
  <div class="cm-rules">
    <div class="cm-rules-head">
      <div>
        <h2>{{ $t('rules') }}</h2>
        <p>{{ $t('rulesDesc') }}</p>
      </div>
      <el-button type="primary" @click="openEdit()">{{ $t('newRule') }}</el-button>
    </div>

    <div v-if="!rules.length" class="cm-rules-empty">
      <Icon icon="lucide:filter" width="56" height="56" />
      <h3>{{ $t('ruleEmpty') }}</h3>
      <p>{{ $t('ruleEmptyDesc') }}</p>
      <el-button type="primary" @click="openEdit()">{{ $t('createFirstRule') }}</el-button>
    </div>

    <div v-else class="cm-rules-list">
      <div v-for="rule in rules" :key="rule.ruleId" class="cm-rule-card">
        <div class="cm-rule-main">
          <div class="cm-rule-name">{{ rule.name }}</div>
          <div class="cm-rule-summary">{{ summary(rule) }}</div>
        </div>
        <el-switch :model-value="rule.enabled === 1" @change="v => toggle(rule, v)" />
        <button class="cm-icon-btn" type="button" @click="openEdit(rule)">
          <Icon icon="lucide:pencil" width="17" height="17" />
        </button>
        <button class="cm-icon-btn cm-danger" type="button" @click="remove(rule)">
          <Icon icon="lucide:trash-2" width="17" height="17" />
        </button>
      </div>
    </div>

    <el-dialog v-model="dialogVisible" :title="form.ruleId ? $t('editRule') : $t('newRule')" width="560px" class="cm-rule-dialog">
      <el-form label-position="top">
        <el-form-item :label="$t('ruleName')">
          <el-input v-model="form.name" maxlength="50" />
        </el-form-item>
        <el-form-item>
          <el-radio-group v-model="form.matchType">
            <el-radio value="any">{{ $t('matchAny') }}</el-radio>
            <el-radio value="all">{{ $t('matchAll') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <div class="cm-form-title">{{ $t('conditionsTitle') }}</div>
        <el-form-item :label="$t('condFromContains')"><el-input v-model="form.conditions.fromContains" clearable /></el-form-item>
        <el-form-item :label="$t('condFromDomain')"><el-input v-model="form.conditions.fromDomain" clearable placeholder="example.com" /></el-form-item>
        <el-form-item :label="$t('condToContains')"><el-input v-model="form.conditions.toContains" clearable /></el-form-item>
        <el-form-item :label="$t('condToDomain')"><el-input v-model="form.conditions.toDomain" clearable placeholder="example.com" /></el-form-item>
        <el-form-item :label="$t('condSubjectContains')"><el-input v-model="form.conditions.subjectContains" clearable /></el-form-item>

        <div class="cm-form-title">{{ $t('actionsTitle') }}</div>
        <el-form-item :label="$t('actMoveToFolder')">
          <el-select v-model="form.actions.moveToFolderId" clearable :placeholder="$t('noneOption')" style="width: 100%">
            <el-option v-for="f in organizeStore.folders" :key="f.folderId" :label="f.name" :value="f.folderId" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('actTag')">
          <el-select v-model="form.actions.tagId" clearable :placeholder="$t('noneOption')" style="width: 100%">
            <el-option v-for="t in organizeStore.tags" :key="t.tagId" :label="t.name" :value="t.tagId" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('actForwardTo')">
          <el-input v-model="form.actions.forwardTo" clearable placeholder="name@example.com" />
        </el-form-item>
        <div class="cm-checks">
          <el-checkbox v-model="form.actions.archive">{{ $t('actArchive') }}</el-checkbox>
          <el-checkbox v-model="form.actions.spam">{{ $t('actSpam') }}</el-checkbox>
          <el-checkbox v-model="form.actions.markRead">{{ $t('actMarkRead') }}</el-checkbox>
          <el-checkbox v-model="form.actions.delete">{{ $t('actDelete') }}</el-checkbox>
          <el-checkbox v-model="form.actions.stopProcessing">{{ $t('actStop') }}</el-checkbox>
        </div>
        <el-form-item :label="$t('sortOrder')">
          <el-input-number v-model="form.sort" :min="0" :max="9999" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">{{ $t('cancel') }}</el-button>
        <el-button type="primary" :loading="saving" @click="save">{{ $t('save') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
// fork 新增（第二批）：收信规则管理页
import {onMounted, reactive, ref} from "vue";
import {Icon} from "@iconify/vue";
import {useI18n} from "vue-i18n";
import {ruleList, ruleAdd, ruleUpdate, ruleToggle, ruleDelete} from "@/request/organize.js";
import {useOrganizeStore} from "@/store/organize.js";

const {t} = useI18n();
const organizeStore = useOrganizeStore();
const rules = ref([]);
const dialogVisible = ref(false);
const saving = ref(false);
const form = reactive(blankForm());

function blankForm() {
  return {
    ruleId: 0, name: '', enabled: 1, matchType: 'any', sort: 0,
    conditions: {fromContains: '', fromDomain: '', toContains: '', toDomain: '', subjectContains: ''},
    actions: {moveToFolderId: null, tagId: null, archive: false, spam: false, markRead: false, forwardTo: '', delete: false, stopProcessing: false}
  };
}

async function load() {
  rules.value = await ruleList();
  organizeStore.load();
}
onMounted(load);

function summary(rule) {
  const c = rule.conditions || {};
  const conds = [
    c.fromContains && `${t('condFromContains')}: ${c.fromContains}`,
    c.fromDomain && `${t('condFromDomain')}: ${c.fromDomain}`,
    c.toContains && `${t('condToContains')}: ${c.toContains}`,
    c.toDomain && `${t('condToDomain')}: ${c.toDomain}`,
    c.subjectContains && `${t('condSubjectContains')}: ${c.subjectContains}`,
  ].filter(Boolean).join(rule.matchType === 'all' ? ' + ' : ' / ');
  const a = rule.actions || {};
  const acts = [
    a.moveToFolderId && t('actMoveToFolder'),
    a.tagId && t('actTag'),
    a.archive && t('actArchive'),
    a.spam && t('actSpam'),
    a.markRead && t('actMarkRead'),
    a.forwardTo && `${t('actForwardTo')}: ${a.forwardTo}`,
    a.delete && t('actDelete'),
  ].filter(Boolean).join(' · ');
  return [conds, acts].filter(Boolean).join(' → ');
}

function openEdit(rule) {
  Object.assign(form, blankForm());
  if (rule) {
    form.ruleId = rule.ruleId;
    form.name = rule.name;
    form.enabled = rule.enabled;
    form.matchType = rule.matchType;
    form.sort = rule.sort;
    Object.assign(form.conditions, rule.conditions || {});
    Object.assign(form.actions, rule.actions || {});
    form.actions.moveToFolderId = rule.actions?.moveToFolderId || null;
    form.actions.tagId = rule.actions?.tagId || null;
  }
  dialogVisible.value = true;
}

async function save() {
  saving.value = true;
  try {
    const data = JSON.parse(JSON.stringify(form));
    data.actions.moveToFolderId = data.actions.moveToFolderId || 0;
    data.actions.tagId = data.actions.tagId || 0;
    if (data.ruleId) await ruleUpdate(data); else await ruleAdd(data);
    ElMessage({message: t('ruleSavedMsg'), type: 'success', plain: true});
    dialogVisible.value = false;
    await load();
  } finally { saving.value = false; }
}

async function toggle(rule, value) {
  await ruleToggle(rule.ruleId, value ? 1 : 0);
  rule.enabled = value ? 1 : 0;
}

async function remove(rule) {
  await ElMessageBox.confirm(t('deleteRuleConfirm', {name: rule.name}), {type: 'warning'});
  await ruleDelete(rule.ruleId);
  await load();
}
</script>

<style scoped>
.cm-rules { padding: 20px 24px; overflow-y: auto; height: 100%; box-sizing: border-box; }
.cm-rules-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 18px; }
.cm-rules-head h2 { margin: 0 0 4px; font-size: 20px; }
.cm-rules-head p { margin: 0; opacity: .65; font-size: 13px; }
.cm-rules-empty { text-align: center; padding: 72px 16px; opacity: .9; }
.cm-rules-empty h3 { margin: 14px 0 6px; }
.cm-rules-empty p { opacity: .65; margin: 0 0 18px; font-size: 13px; }
.cm-rules-list { display: flex; flex-direction: column; gap: 10px; }
.cm-rule-card { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border: 1px solid var(--cm-border, rgba(0,0,0,.08)); border-radius: var(--cm-radius, 10px); }
.cm-rule-main { flex: 1; min-width: 0; }
.cm-rule-name { font-weight: 600; }
.cm-rule-summary { font-size: 12.5px; opacity: .65; margin-top: 3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cm-icon-btn { border: 0; background: transparent; cursor: pointer; padding: 6px; color: inherit; opacity: .75; }
.cm-icon-btn:hover { opacity: 1; }
.cm-danger:hover { color: #ef4444; }
.cm-form-title { font-weight: 600; margin: 14px 0 8px; }
.cm-checks { display: flex; flex-wrap: wrap; gap: 6px 18px; margin-bottom: 14px; }
</style>
