function graphemes(value) {
    const text = String(value ?? '');
    if (typeof Intl.Segmenter === 'function') {
        return Array.from(new Intl.Segmenter(undefined, {granularity:'grapheme'}).segment(text), item => item.segment);
    }
    return Array.from(text);
}

export function buildTypingPlan(fragment, prefix) {
    const steps = [], rubies = [];
    function walk(node, ruby = null) {
        if (node.nodeType === Node.ELEMENT_NODE && node.localName === 'img') {
            node.style.visibility = 'hidden';
            steps.push({grapheme:'',reveal:()=>{node.style.visibility=''}}); return;
        }
        if (node.nodeType === Node.TEXT_NODE) {
            const characters = graphemes(node.data); node.data = '';
            characters.forEach(grapheme => {
                const step = {grapheme, reveal:() => node.appendData(grapheme)};
                steps.push(step); if (ruby) ruby.steps.push(step);
            }); return;
        }
        if (node.nodeType === Node.ELEMENT_NODE && node.localName === 'ruby') {
            const rt = node.querySelector(':scope > rt');
            if (rt) {
                const reading = graphemes(rt.textContent);
                const shell = document.createElement('span'); shell.className = prefix + '-ruby-reading-shell';
                const ghost = document.createElement('span'); ghost.className = prefix + '-ruby-reading-ghost'; ghost.append(...rt.childNodes);
                const visible = document.createElement('span'); visible.className = prefix + '-ruby-reading-visible';
                // Preserve the full reading's script classification during each partial reveal.
                visible.append(...Array.from(ghost.childNodes, child => child.cloneNode(true)));
                const cursor = document.createTreeWalker(visible, NodeFilter.SHOW_TEXT);
                const reveals = [];
                while (cursor.nextNode()) {
                    const text = cursor.currentNode;
                    for (const g of graphemes(text.data)) reveals.push(() => text.appendData(g));
                    text.data = '';
                }
                let shown = 0;
                shell.setAttribute('aria-hidden','true'); shell.append(ghost,visible);
                rt.replaceChildren(shell); rt.setAttribute('aria-label',reading.join(''));
                const context = {rt,ghost,steps:[]}; rubies.push(context);
                [...node.childNodes].filter(child => !['rt','rp'].includes(child.localName)).forEach(child => walk(child, context));
                context.steps.forEach((step,index) => {
                    const reveal = step.reveal;
                    step.reveal = () => {
                        reveal();
                        const count = Math.max(1, Math.round((index+1)*reading.length/context.steps.length));
                        while (shown < Math.min(count,reveals.length)) reveals[shown++]();
                    };
                }); return;
            }
        }
        [...node.childNodes].forEach(child => walk(child,ruby));
    }
    walk(fragment);
    return {fragment,steps,finish(){
        rubies.forEach(({rt,ghost}) => {rt.replaceChildren(...ghost.childNodes);rt.removeAttribute('aria-label')});
    }};
}
