const chat = document.getElementById('chat');
const form = document.getElementById('chatForm');
const question = document.getElementById('question');
const trace = document.getElementById('trace');
const sourceUsed = document.getElementById('sourceUsed');

// 1. SAFE VALUE CONVERSION
function toSafeString(value) {
    if (value === null || value === undefined) {return '';}
    if (typeof value === 'string') {return value;}
    if (typeof value === 'object') {
        try {return JSON.stringify(value, null, 2);} 
        catch (error) {return '[Unable to display object]';}
    }

    return String(value);
}

// 2. HTML ESCAPING
function escapeHtml(value = '') {
    const s = toSafeString(value);
    return s.replace(/[&<>'"]/g, c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        "'": '&#39;',
        '"': '&quot;'
    }[c]));
}

function formatText(value = '') {
    return escapeHtml(value).replace(/\n/g, '<br>');
}

// 3. CHAT MESSAGE RENDERING
function addMessage(role, text, source = '', citations = []) {
    const wrap = document.createElement('div');
    wrap.className = `message ${role}`;

    // Ensure citations are always an array
    if (!Array.isArray(citations)) {citations = [];}

    // Render citations safely
    const citeHtml = citations.length ? `
            <div class="citations">
                <strong>Sources</strong><br>
                ${citations.map(c => {

                    // Citation is a plain string
                    if (typeof c === 'string') {return escapeHtml(c);}

                    // Citation is an object
                    if (c && typeof c === 'object') {
                        const title = escapeHtml(c.title || 'Source');
                        if (typeof c.url === 'string' && c.url) {
                            return `
                                <a href="${escapeHtml(c.url)}"
                                   target="_blank"
                                   rel="noopener noreferrer">
                                    ${title}
                                </a>
                            `;
                        }
                        return title;
                    }
                    return '';
                  }).join('<br>')}
            </div>
        `: '';

    const avatar = role === 'assistant' ? 'AI' : 'You';
    wrap.innerHTML = `
        <div class="avatar">${avatar}</div>
        <div class="bubble">
            ${formatText(text)}
            ${source
                ? `<div class="answer-source">
                       Source: ${escapeHtml(source)}
                   </div>`
                : ''
            }
            ${citeHtml}
        </div>
    `;
    chat.appendChild(wrap);
    chat.scrollTop = chat.scrollHeight;
}

// 4. LANGGRAPH TRACE RENDERING
function renderTrace(items = []) {
    if (!Array.isArray(items)) {items = [items];}
    trace.innerHTML = items.length ? items.map(item => ` <div class="trace-item"> ${escapeHtml(item)} </div>`).join('') : '<div class="empty">No trace.</div>';
}

// 5. CHAT API REQUEST
async function askAgent(q) {
    if (!q || !q.trim()) {return;}
    addMessage('user', q);
    question.value = '';
    renderTrace(['Running LangGraph workflow...']);
    sourceUsed.textContent = 'Running';
    const btn = form.querySelector('button');
    btn.disabled = true;
    try {
        const res = await fetch('/api/chat', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                question: q
            })
        });

        // Parse API response
        const data = await res.json();

        // Debug API response
        console.log('HR-Nexus API Response:', data);
        console.log('Answer type:', typeof data.answer);
        console.log('Source type:', typeof data.source_used);
        console.log('Trace type:', typeof data.trace);
        console.log('Citations:', data.citations);

        // Handle HTTP errors
        if (!res.ok) {
            const errorMessage =
                typeof data.detail === 'string' ? data.detail : toSafeString(data.detail) || 'Request failed';
            throw new Error(errorMessage);
        }

        // Extract response fields safely
        const answer = data.answer ?? 'No response received from the AI agent.';
        const source = data.source_used ?? '';
        const citations = Array.isArray(data.citations) ? data.citations : [];
        const traceItems = Array.isArray(data.trace) ? data.trace : data.trace ? [data.trace] : [];

        // Display assistant response
        addMessage(
            'assistant',
            answer,
            source,
            citations
        );

        // Display LangGraph execution trace
        renderTrace(traceItems);

        // Update source indicator
        sourceUsed.textContent = toSafeString(source) || 'Unknown';
    }

    catch (error) {
        console.error('HR-Nexus Chat Error:', error);
        addMessage(
            'assistant',
            `Error: ${error.message || 'Something went wrong.'}`
        );

        renderTrace(['Request failed']);
        sourceUsed.textContent = 'Error';
    }
    finally {btn.disabled = false;}
}

// 6. CHAT FORM SUBMISSION
form.addEventListener('submit', e => {
    e.preventDefault();
    const q = question.value.trim();
    if (q) {askAgent(q);}
});

// 7. EXAMPLE QUESTIONS
document.querySelectorAll('.example').forEach(button => {
    button.addEventListener('click', () => {
        askAgent(button.textContent.trim());
    });
});

// 8. DOCUMENT UPLOAD MODAL
const modal = document.getElementById('uploadModal');
const openUpload = document.getElementById('openUpload');
const closeUpload = document.getElementById('closeUpload');
const uploadBtn = document.getElementById('uploadBtn');

openUpload.onclick = () => {modal.classList.remove('hidden');};
closeUpload.onclick = () => {modal.classList.add('hidden');};

// 9. DOCUMENT INGESTION
uploadBtn.onclick = async () => {
    const file = document.getElementById('fileInput').files[0];
    const key = document.getElementById('adminKey').value;
    const status = document.getElementById('uploadStatus');

    // Validate file
    if (!file) {
        status.textContent = 'Choose a file first.';
        return;
    }

    status.textContent = 'Indexing document...';
    uploadBtn.disabled = true;
    const fd = new FormData();
    fd.append('file', file);

    try {
        const response = await fetch('/api/ingest', {
            method: 'POST',
            headers: {'X-Admin-Key': key},
            body: fd
        });

        const data = await response.json();
        console.log('HR-Nexus Ingestion Response:', data);

        if (!response.ok) {
            const errorMessage = typeof data.detail === 'string' ? data.detail : toSafeString(data.detail) || 'Upload failed';
            throw new Error(errorMessage);
        }
        status.textContent = `Indexed ${toSafeString(data.file)}: ${toSafeString(data.chunks)} chunks.`;
    }
    catch (error) {
        console.error('HR-Nexus Ingestion Error:', error);
        status.textContent = `Error: ${error.message}`;
    }
    finally {uploadBtn.disabled = false;}
};
