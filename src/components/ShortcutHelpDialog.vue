<script setup>
import { nextTick, ref, watch } from 'vue'
const props = defineProps({ open: Boolean })
const emit = defineEmits(['close'])
const dialog = ref(null)
let opener = null
const close = () => {
  if (dialog.value?.open) dialog.value.close()
  emit('close')
  opener?.isConnected && opener.focus({ preventScroll: true })
  opener = null
}
watch(() => props.open, async open => {
  await nextTick()
  if (open && !dialog.value.open) {
    opener = document.activeElement
    dialog.value.showModal()
    dialog.value.scrollTop = 0
    dialog.value.querySelector('.shortcut-help-content').scrollTop = 0
  } else if (!open && dialog.value.open) close()
})
</script>

<template>
<dialog ref="dialog" @cancel.prevent="close" @close="emit('close')" @keydown.stop class="shortcut-help-dialog" id="shortcutHelpDialog" aria-labelledby="shortcutHelpTitle" aria-describedby="shortcutHelpNote">
    <header class="shortcut-help-header">
        <h2 id="shortcutHelpTitle">快捷键一览</h2>
        <button class="shortcut-help-close" type="button" data-shortcut-close @click="close" aria-label="关闭快捷键一览" autofocus>×</button>
    </header>
    <div class="shortcut-help-content" tabindex="0" role="region" aria-label="快捷键列表">
        <section aria-labelledby="shortcutEditTitle">
            <h3 id="shortcutEditTitle">选框与区域编辑</h3>
            <p id="shortcutHelpNote">成功导入 JSON 后，在显示边界的编辑状态下生效。先点击 PDF 编辑区；输入框、工具栏和弹窗内保留正常键盘操作。</p>
            <table><thead><tr><th scope="col">快捷键</th><th scope="col">功能</th></tr></thead><tbody>
                <tr><td>鼠标左键拖动</td><td>框选同页多个区域；拖动任一已选区域的移动图标可整体移动，右键可批量应用；Esc取消框选或未提交的拖动</td></tr>
                <tr><td><kbd>Ctrl</kbd> + 单击</td><td>多选或取消选中同页区域；右键可应用到相同组合</td></tr>
                <tr><td><kbd>空格</kbd></td><td>选中当前页第一个框</td></tr>
                <tr><td><kbd>Shift</kbd> + <kbd>空格</kbd></td><td>从第 1 页开始，定位并选中整份 PDF 的第一个红框，无需预先选中区域</td></tr>
                <tr><td><kbd>Tab</kbd></td><td>选中下一个框，可跨页</td></tr>
                <tr><td><kbd>Shift</kbd> + <kbd>Tab</kbd></td><td>选中上一个框，可跨页</td></tr>
                <tr><td><kbd>[</kbd></td><td>选中红框后，跳到上一个红框，可跨页</td></tr>
                <tr><td><kbd>]</kbd></td><td>选中红框后，跳到下一个红框，可跨页</td></tr>
                <tr><td><kbd>Enter</kbd></td><td>打开选中框的字号、行间距设置</td></tr>
                <tr><td><kbd>↑</kbd> <kbd>↓</kbd> <kbd>←</kbd> <kbd>→</kbd></td><td>移动选中框（多选时整体移动），每次 1px</td></tr>
                <tr><td><kbd>Shift</kbd> + 方向键</td><td>移动选中框（多选时整体移动），每次 10px</td></tr>
                <tr><td><kbd>Ctrl</kbd> + <kbd>←</kbd> / <kbd>→</kbd></td><td>缩小 / 增加宽度，每次 1px，左边保持固定</td></tr>
                <tr><td><kbd>Ctrl</kbd> + <kbd>↑</kbd> / <kbd>↓</kbd></td><td>缩小 / 增加高度，每次 1px，上边保持固定</td></tr>
                <tr><td><kbd>Ctrl</kbd> + <kbd>Shift</kbd> + 方向键</td><td>调整当前框宽高，每次 10px</td></tr>
            </tbody></table>
            <p>移动或拉伸时边框即时变化；连续操作停手满 1 秒后更新正式页面，期间所有移动和拉伸合计记为一步，可整体撤销或重做。预览模式只读。</p>
        </section>
        <section aria-labelledby="shortcutHistoryTitle">
            <h3 id="shortcutHistoryTitle">撤销与重做</h3>
            <p>合并阶段记录合并与取消合并。成功导入 JSON 或恢复页面后，历史清零，以当前页面为新起点，只撤销和重做之后的编辑；不能回退到之前的合并阶段。</p>
            <table><thead><tr><th scope="col">快捷键</th><th scope="col">功能</th></tr></thead><tbody>
                <tr><td><kbd>Ctrl</kbd> + <kbd>Z</kbd></td><td>上一步：撤销上一次编辑</td></tr>
                <tr><td><kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd> 或 <kbd>Ctrl</kbd> + <kbd>Y</kbd></td><td>下一步：重做最近撤销的编辑</td></tr>
            </tbody></table>
            <p>macOS：使用 ⌘ + Z 撤销，⌘ + Shift + Z 重做。输入框和弹窗内保留原有键盘行为。</p>
        </section>
        <section aria-labelledby="shortcutZoomTitle">
            <h3 id="shortcutZoomTitle">页面缩放</h3>
            <table><thead><tr><th scope="col">快捷键</th><th scope="col">功能</th></tr></thead><tbody>
                <tr><td><kbd>Ctrl</kbd> + <kbd>+</kbd> 或 <kbd>=</kbd></td><td>放大 PDF</td></tr>
                <tr><td><kbd>Ctrl</kbd> + <kbd>−</kbd></td><td>缩小 PDF</td></tr>
                <tr><td><kbd>Ctrl</kbd> + <kbd>0</kbd></td><td>恢复 100% 缩放</td></tr>
                <tr><td><kbd>Ctrl</kbd> + 鼠标滚轮</td><td>在 PDF 区域内，向上放大、向下缩小</td></tr>
            </tbody></table>
            <p>缩放需先加载 PDF；macOS 可将上述缩放操作中的 Ctrl 换成 ⌘ Command。</p>
        </section>
        <section aria-labelledby="shortcutDialogTitle">
            <h3 id="shortcutDialogTitle">页码、弹窗与取消</h3>
            <table><thead><tr><th scope="col">快捷键</th><th scope="col">功能</th></tr></thead><tbody>
                <tr><td><kbd>Enter</kbd></td><td>页码输入框：跳转到输入页；智能合并页码框：确认范围；字号设置输入框：应用设置</td></tr>
                <tr><td><kbd>Esc</kbd></td><td>取消全部选中、取消正在进行的拖动；关闭弹窗；退出合并或取消合并模式</td></tr>
            </tbody></table>
        </section>
    </div>
    <footer class="shortcut-help-footer"><button type="button" data-shortcut-close @click="close">关闭</button></footer>
</dialog>
</template>
