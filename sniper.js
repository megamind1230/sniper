// sniper - stupid simple note/screenshot capture for CopyQ
// Copyright (C) 2026 megamind1230 <hassan24641@gmail.com>
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU General Public License for more details.

// Source this file from a CopyQ command, then call sniper().
// Helpers are intentionally global so they can be smoke-tested with:
//   copyq eval 'source("/path/to/sniper.js"); print(...)'

var SNIPER_DEFAULTS = {
    file: '~/org/inbox.org',
    format: 'org',
    image_dir: '~/org/imgs',
    terminal: 'foot',
    editor: 'nvim',
    timestamp: 'yyyy-MM-dd ddd HH:mm'
};

sniperGetenv = function(name) {
    var r = execute('sh', '-c', 'printf %s "$' + name + '"');
    if (!r || r.exit_code !== 0)
        return '';
    return str(r.stdout);
};

sniperReadFile = function(path) {
    var r = execute('cat', path);
    if (!r || r.exit_code !== 0)
        return null;
    return str(r.stdout);
};

sniperExists = function(path) {
    var r = execute('test', '-e', path);
    return !!r && r.exit_code === 0;
};

sniperDirname = function(path) {
    var i = path.lastIndexOf('/');
    return i <= 0 ? '.' : path.substring(0, i);
};

sniperExpand = function(path, home, relativeTo) {
    if (!path)
        return path;
    if (path === '~')
        return home;
    if (path.substring(0, 2) === '~/')
        return home + '/' + path.substring(2);
    if (path.charAt(0) === '/')
        return path;
    return relativeTo.replace(/\/$/, '') + '/' + path;
};

sniperLoadConfig = function(overrides) {
    var home = sniperGetenv('HOME');
    var cfg = {};
    for (var key in SNIPER_DEFAULTS)
        cfg[key] = SNIPER_DEFAULTS[key];

    var configPath = (overrides && overrides.configPath)
        ? str(overrides.configPath)
        : sniperGetenv('SNIPER_CONFIG');
    if (!configPath)
        configPath = home + '/.config/sniper/config';

    var contents = sniperReadFile(configPath) || '';
    var lines = contents.split(/\r?\n/);
    for (var i = 0; i < lines.length; ++i) {
        var line = lines[i].replace(/^\s+|\s+$/g, '');
        if (!line || line.charAt(0) === '#')
            continue;
        var eq = line.indexOf('=');
        if (eq < 0)
            continue;
        var name = line.substring(0, eq).replace(/^\s+|\s+$/g, '');
        if (!SNIPER_DEFAULTS.hasOwnProperty(name))
            continue;
        var value = line.substring(eq + 1).replace(/^\s+|\s+$/g, '');
        value = value.replace(/^(["'])(.*)\1$/, '$2');
        if (value)
            cfg[name] = value;
    }

    if (overrides) {
        for (var option in overrides) {
            var override = str(overrides[option]);
            if (option !== 'configPath' && override)
                cfg[option] = override;
        }
    }

    cfg.file = sniperExpand(cfg.file, home, home);
    cfg.image_dir = sniperExpand(cfg.image_dir, home, sniperDirname(cfg.file));
    if (cfg.format !== 'org' && cfg.format !== 'md' && cfg.format !== 'txt') {
        serverLog('sniper: unknown format "' + cfg.format + '", using org');
        cfg.format = 'org';
    }
    return cfg;
};

sniperImage = function() {
    // The in-menu action can supply an image from the selected CopyQ item.
    var selected = selectedItemsData();
    var item = selected && selected.length ? selected[0] : null;
    var hasItemFormat = function(format) {
        return !!(item && item[format] && item[format].length);
    };

    var preferred = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp'];
    var mime = '';
    for (var i = 0; i < preferred.length; ++i) {
        if (hasClipboardFormat(preferred[i]) || hasItemFormat(preferred[i])) {
            mime = preferred[i];
            break;
        }
    }
    if (!mime) {
        var formats = str(clipboard('?')).split(/\r?\n/);
        for (var j = 0; j < formats.length; ++j) {
            if (formats[j].indexOf('image/') === 0) {
                mime = formats[j].replace(/;.*$/, '');
                break;
            }
        }
    }
    if (!mime && item) {
        for (var format in item) {
            if (format.indexOf('image/') === 0) {
                mime = format;
                break;
            }
        }
    }
    if (!mime)
        return null;

    var data = clipboard(mime);
    if (!data || data.length === 0)
        data = hasItemFormat(mime) ? item[mime] : null;
    if (!data || data.length === 0)
        return null;

    var ext = mime.substring('image/'.length);
    if (ext === 'jpeg')
        ext = 'jpg';
    return {mime: mime, data: data, ext: ext};
};

sniperSaveImage = function(cfg, image) {
    var madeDir = execute('mkdir', '-p', cfg.image_dir);
    if (!madeDir || madeDir.exit_code !== 0)
        throw 'Failed to create image directory: ' + cfg.image_dir;

    var stem = dateString('yyyyMMdd-HHmmss');
    var path = cfg.image_dir + '/' + stem + '.' + image.ext;
    for (var i = 1; sniperExists(path); ++i)
        path = cfg.image_dir + '/' + stem + '-' + i + '.' + image.ext;

    var written = execute('tee', path, null, image.data);
    if (!written || written.exit_code !== 0 || !sniperExists(path))
        throw 'Failed to save image: ' + path;
    return path;
};

sniperHtmlEscape = function(text) {
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
};

sniperAsk = function(imagePath) {
    var initial = str(clipboard()).split(/\r?\n/)[0].replace(/^\s+|\s+$/g, '');
    if (initial.length > 2000)
        initial = initial.substring(0, 2000);

    var label;
    if (imagePath) {
        var name = imagePath.substring(imagePath.lastIndexOf('/') + 1);
        label = '<img src="file://' + sniperHtmlEscape(imagePath.replace(/ /g, '%20'))
            + '" width="240"><br>Attached: ' + sniperHtmlEscape(name);
    } else {
        label = 'Quick note';
    }

    return dialog(
        '.title', 'sniper',
        '.onTop', true,
        '.label', label,
        'Note', initial
    );
};

sniperCaptionLine = function(cfg, caption) {
    if (cfg.format === 'org')
        return '* ' + caption;
    if (cfg.format === 'md')
        return '- ' + caption;
    return caption;
};

sniperRenderEntry = function(cfg, caption, imagePath, timestamp) {
    var imageLine = '';
    if (imagePath) {
        if (cfg.format === 'org')
            imageLine = '[[file:' + imagePath.replace(/ /g, '%20') + ']]\n';
        else if (cfg.format === 'md')
            imageLine = '![](' + '<' + imagePath + '>' + ')\n';
        else
            imageLine = imagePath + '\n';
    }

    if (cfg.format === 'org')
        return '* ' + caption + '\n[' + timestamp + ']\n' + imageLine + '\n';
    if (cfg.format === 'md')
        return '- ' + caption + '\n> ' + timestamp + '\n' + imageLine + '\n';
    return caption + '\n' + timestamp + '\n' + imageLine + '\n';
};

sniperFindLine = function(cfg, caption) {
    var contents = sniperReadFile(cfg.file);
    if (contents === null)
        return -1;
    var wanted = sniperCaptionLine(cfg, caption);
    var lines = contents.split(/\r?\n/);
    for (var i = 0; i < lines.length; ++i) {
        if (lines[i] === wanted)
            return i + 1;
    }
    return -1;
};

sniperAppend = function(cfg, entry) {
    var madeDir = execute('mkdir', '-p', sniperDirname(cfg.file));
    if (!madeDir || madeDir.exit_code !== 0)
        throw 'Failed to create note directory: ' + sniperDirname(cfg.file);
    var result = execute('tee', '-a', cfg.file, null, entry);
    if (!result || result.exit_code !== 0)
        throw 'Failed to append to: ' + cfg.file;
};

sniperOpenAtLine = function(cfg, line) {
    var result = execute(cfg.terminal, '-e', cfg.editor, '+' + line, cfg.file);
    if (!result || result.exit_code !== 0)
        throw 'Failed to open editor at line ' + line;
};

sniperRun = function(overrides) {
    var cfg = sniperLoadConfig(overrides);
    var image = sniperImage();
    var imagePath = image ? sniperSaveImage(cfg, image) : '';

    var answer = sniperAsk(imagePath);
    if (answer === undefined || answer === null) {
        if (imagePath)
            execute('rm', '-f', imagePath);
        return;
    }

    var caption = String(answer).replace(/^\s+|\s+$/g, '');
    if (!caption) {
        if (!imagePath)
            return;
        caption = '(image)';
    }

    var line = sniperFindLine(cfg, caption);
    if (line > 0) {
        if (imagePath)
            execute('rm', '-f', imagePath);
        sniperOpenAtLine(cfg, line);
        return;
    }

    var timestamp = dateString(cfg.timestamp);
    sniperAppend(cfg, sniperRenderEntry(cfg, caption, imagePath, timestamp));
};

sniper = function(overrides) {
    try {
        sniperRun(overrides);
    } catch (error) {
        popup('sniper', '' + error, 5000);
        serverLog('sniper error: ' + error);
    }
};
