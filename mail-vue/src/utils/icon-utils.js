import {getExtName} from "@/utils/file-utils.js";

export function getIconByName(filename) {
    const extName = getExtName(filename)
    if (['zip', 'rar', '7z', 'tar', 'tgz'].includes(extName)) return {
        icon: 'lucide:file-archive',
        width: '24px',
        height: '24px',
        color: '',
    };
    if (['png', 'jpg', 'jpeg','gif','webp','jfif'].includes(extName)) return {
        icon: 'lucide:image',
        width: '24px',
        height: '24px',
        color: ''
    };
    if (['mp4', 'avi', 'mkv', 'mov', 'wmv', 'flv'].includes(extName)) return {
        icon: 'lucide:file-video',
        width: '24px',
        height: '24px',
        color: ''
    };
    if (['txt','md','ini','conf'].includes(extName)) return {
        icon: 'lucide:file-text',
        width: '24px',
        height: '24px',
        color: ''
    };
    if (['doc', 'docx'].includes(extName)) return {
        icon: 'lucide:file-text',
        width: '23px',
        height: '23px',
        color: ''
    };
    if (['xls', 'csv', 'xlsx'].includes(extName)) return {
        icon: 'lucide:file-text',
        width: '23px',
        height: '23px',
        color: ''
    };
    if (['mp3', 'wav', 'aac', 'ogg', 'flac', 'm4a'].includes(extName)) return {
        icon: 'lucide:file-audio',
        width: '24px',
        height: '24px',
        color: ''
    };
    if (['ppt', 'pptx', 'pps', 'potx', 'pot'].includes(extName)) return {
        icon: 'lucide:file-text',
        width: '24px',
        height: '24px',
        color: ''
    };
    if (extName === 'pdf') return {
        icon: 'lucide:file-text',
        width: '24px',
        height: '24px',
        color: ''
    };
    return {
        icon: 'lucide:paperclip',
        width: '24px',
        height: '24px',
        color: ''
    };

}
