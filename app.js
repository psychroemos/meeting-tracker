        const ASSIGNMENT_TYPES = [
            'Opening Prayer',
            'OCLM Chairman',
            '10 mins talk',
            'Espiritual na Hiyas',
            'Pamumuhay',
            'CBS',
            'CBS Reader',
            'Closing prayer'
        ];

        // Names to highlight and show at the bottom of the assignments grid

        // Names with blue highlight in assignments grid

        // Names with green highlight in assignments grid (at the very bottom)

        const BROTHER_CATEGORIES = ['Elder', 'MS', 'Brother'];

        function normalizeBrotherName(name) {
            return (name || '').toLowerCase().trim().replace(/\s+/g, ' ');
        }

        function getBrotherCategory(brother) {
            if (!brother) return 'Elder';
            return brother.category || 'Elder';
        }

        // v44: pagkakasunod ayon sa pribilehiyo para sa Excel — Elder > MS > Pub/Brother
        function brotherPrivRank(brother) {
            const c = getBrotherCategory(brother);
            return c === 'Elder' ? 0 : c === 'MS' ? 1 : 2;
        }

        function getBrotherRowClass(brother, rowIdx) {
            return ''; // v14: badge + group header na lang (walang kulay ang buong hilera)
        }

        let brothers = [];
        let people = []; // roster ng lahat ng kapatid (Masterlist) para sa student parts
        let assignments = [];
        let sundayAssignments = [];
        let brotherEligibility = {};
        let currentView = 'grid';
        let undoStack = [];
        let selectedDate = null;
        let selectedType = null;
        let autoAssignPreview = null;
        let autoAssignUnfilled = 0;
        let autoAssignTbaLN = 0; // v62: ilang Lokal na Pangangailangan ang iniwang TBA
        let workbookPreview = null;
        let meetingEditorData = {}; // Stores editable fields for PDF editor
        let gridStartMonth = 1; // 1-12, the first month shown in the grid
        let gridStartYear = null; // v24: taon ng unang buwan sa grid (null = taon ng Select Month)
        const GRID_MONTH_COUNT = 6; // default number of months visible at once (v24: 3 / 6 / 12, naaalala)
        let gridSearchTerm = '';
        let expandedEligibilityId = null;

        function checkBackupReminder() {
            if (brothers.length === 0 && assignments.length === 0) return;
            const last = localStorage.getItem('nc_lastBackup');
            const days = last ? (Date.now() - new Date(last).getTime()) / 86400000 : Infinity;
            if (days >= 7) {
                const banner = document.getElementById('backupReminder');
                if (banner) banner.classList.remove('hidden');
            }
        }

        // Initialize
        const APP_VERSION = 'v83'; // laging kapareho ng CACHE_NAME sa sw.js
        // v81: pangalan ng app ayon sa "Congregation name" sa Settings
        function updateAppTitle() {
            const cong = String(meetingSettings.congName || '').replace(/\s*congregation\s*$/i, '').trim();
            const t = `OCLM Assignment Tracker${cong ? ' – ' + cong : ''}`;
            const el = document.getElementById('appTitle'); if (el) el.textContent = '📋 ' + t;
            document.title = t;
        }
        function init() {
            const vEl = document.getElementById('appVersion'); if (vEl) vEl.textContent = APP_VERSION;
            loadData();
            loadMeetingEditorData();
            updateAppTitle(); // v81
            fillWeeksFromBuiltInWorkbook(); // v61: punan ang mga linggong hindi pa na-i-import (mula sa naka-bundle na workbook)
            autoLoadBundledWorkbooks(); // v52: laging basahin ang context mula sa naka-bundle na EPUB (hindi umaasa sa manu-manong import)
            if (refreshBrotherCategories()) saveData(); // itugma ang Elder/MS/Brother sa Roster
            // Get current date in Philippine time (Asia/Manila)
            const manilaStr = new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila' });
            const phTime = new Date(manilaStr);
            const monthStr = `${phTime.getFullYear()}-${String(phTime.getMonth() + 1).padStart(2, '0')}`;
            document.getElementById('monthSelect').value = monthStr;
            document.getElementById('monthSelect').addEventListener('change', function() {
                updateGridStartMonth();
                render();
            });
            updateGridStartMonth();
            switchView('grid'); // Show grid view by default
                    checkBackupReminder();
            syncInit(); // v72: GitHub sync (kunin ang pinakabagong data)
        }

        // Set grid start month based on selected month (center it in the visible range)
        // ===== v24: grid na gumagalaw sa iba't ibang taon =====
        function getGridMonthCount() {
            const v = Number(localStorage.getItem('nc_gridMonths'));
            return [3, 6, 12].includes(v) ? v : GRID_MONTH_COUNT;
        }
        function gridSelectedYear() {
            const v = document.getElementById('monthSelect')?.value || manilaTodayISO().slice(0, 7);
            return Number(v.split('-')[0]) || Number(manilaTodayISO().slice(0, 4));
        }
        function gridStartKey() {
            const y = gridStartYear || gridSelectedYear();
            const m = Math.min(12, Math.max(1, Number(gridStartMonth) || 1));
            return `${y}-${String(m).padStart(2, '0')}`;
        }
        // Listahan ng mga buwang nakikita: [{ key: 'YYYY-MM', y, m }]
        function gridMonthList() {
            const start = gridStartKey(), out = [];
            for (let i = 0; i < getGridMonthCount(); i++) {
                const key = addMonthsKey(start, i);
                const [y, m] = key.split('-').map(Number);
                out.push({ key, y, m });
            }
            return out;
        }
        function gridMonthLabel(key, short) {
            const [y, m] = key.split('-').map(Number);
            const names = short ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
                : ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
            return `${names[m - 1]} ${y}`;
        }
        function setGridStartKey(key) {
            if (!/^\d{4}-\d{2}$/.test(key || '')) return;
            const [y, m] = key.split('-').map(Number);
            gridStartYear = y; gridStartMonth = m;
            renderMonthScrollPills();
            renderGrid();
        }
        // Kapag pinalitan ang Select Month: isang buwan bago nito ang simula, para kita rin ang nakaraang buwan
        function updateGridStartMonth() {
            const sel = document.getElementById('monthSelect')?.value;
            const key = /^\d{4}-\d{2}$/.test(sel || '') ? addMonthsKey(sel, -1) : addMonthsKey(manilaTodayISO().slice(0, 7), -1);
            const [y, m] = key.split('-').map(Number);
            gridStartYear = y; gridStartMonth = m;
            renderMonthScrollPills();
        }

        // Render the month pill buttons (v24: 6 buwan bago at pagkatapos ng nakikita, tumatawid ng taon)
        function renderMonthScrollPills() {
            const container = document.getElementById('monthScrollPills');
            const count = getGridMonthCount(), start = gridStartKey(), end = addMonthsKey(start, count - 1);
            const nowKey = manilaTodayISO().slice(0, 7);
            if (container) {
                let html = '';
                const first = addMonthsKey(start, -6), total = count + 12;
                for (let i = 0; i < total; i++) {
                    const k = addMonthsKey(first, i);
                    const [y, m] = k.split('-').map(Number);
                    const cls = 'month-pill' + (k === start ? ' active' : (k > start && k <= end) ? ' in-range' : '') + (k === nowKey ? ' now' : '');
                    if (i === 0 || m === 1) html += `<span class="pill-year">${y}</span>`;
                    html += `<button class="${cls}" title="${gridMonthLabel(k)}${k === nowKey ? ' (this month)' : ''}" onclick="setGridStartKey('${k}')">${gridMonthLabel(k, true).split(' ')[0]}</button>`;
                }
                container.innerHTML = html;
            }
            const ctl = document.getElementById('gridRangeControls');
            if (ctl) {
                ctl.innerHTML = `<span class="grid-range-label">${gridMonthLabel(start, true)} – ${gridMonthLabel(end, true)}</span>
                    <label class="grid-range-count">Show <select onchange="setGridMonthCount(this.value)">${[3, 6, 12].map(n => `<option value="${n}" ${n === count ? 'selected' : ''}>${n} months</option>`).join('')}</select></label>
                    <button class="btn-secondary text-sm" onclick="gridJumpToday()" title="Start from last month">📍 Today</button>`;
            }
        }

        // Set start month directly (luma: buwan lang, sa kasalukuyang taon ng grid)
        function setGridStartMonth(m) {
            setGridStartKey(`${gridStartYear || gridSelectedYear()}-${String(Math.min(12, Math.max(1, Number(m) || 1))).padStart(2, '0')}`);
        }

        // Shift month range by delta (-1 = left, +1 = right) — v24: walang hangganan, tumatawid ng taon
        function shiftMonthRange(delta) {
            setGridStartKey(addMonthsKey(gridStartKey(), Number(delta) || 0));
        }
        function gridPageBack() { shiftMonthRange(-getGridMonthCount()); }
        function gridPageForward() { shiftMonthRange(getGridMonthCount()); }
        function gridJumpToday() { setGridStartKey(addMonthsKey(manilaTodayISO().slice(0, 7), -1)); }
        function setGridMonthCount(n) {
            const v = Number(n);
            if (![3, 6, 12].includes(v)) return;
            localStorage.setItem('nc_gridMonths', String(v));
            renderMonthScrollPills();
            renderGrid();
        }

        // Local storage functions
        function saveData() {
            localStorage.setItem('nc_brothers', JSON.stringify(brothers));
            localStorage.setItem('nc_assignments', JSON.stringify(assignments));
            localStorage.setItem('nc_sundayAssignments', JSON.stringify(sundayAssignments));
            localStorage.setItem('nc_brotherEligibility', JSON.stringify(brotherEligibility));
            localStorage.setItem('nc_people', JSON.stringify(people));
            syncMarkDirty(); // v72
        }

        function loadData() {
            const savedBrothers = localStorage.getItem('nc_brothers');
            const savedAssignments = localStorage.getItem('nc_assignments');
            const savedSunday = localStorage.getItem('nc_sundayAssignments');
            const savedEligibility = localStorage.getItem('nc_brotherEligibility');
            
            if (savedBrothers) brothers = JSON.parse(savedBrothers);
            if (savedAssignments) assignments = JSON.parse(savedAssignments);
            loadNameAliases(); // v64
            if (ensurePamSlots()) localStorage.setItem('nc_assignments', JSON.stringify(assignments)); // v62
            if (savedSunday) sundayAssignments = JSON.parse(savedSunday);
            if (savedEligibility) brotherEligibility = JSON.parse(savedEligibility);
            const savedPeople = localStorage.getItem('nc_people');
            if (savedPeople) people = JSON.parse(savedPeople);
            loadStudentSettings();
            loadMeetingSettings();
            
            
            // Auto-fix names: convert "Last, First" or "Last. First" to "First Last"
            // v23: huwag galawin kung tugma na sa isang tao sa Roster (hal. "Domingo Jr. Nasayao")
            let namesFixed = false;
            const rosterNames = new Set(people.map(p => normalizeBrotherName(`${p.first} ${p.last}`)));
            brothers.forEach(brother => {
                if (brother.name && !rosterNames.has(normalizeBrotherName(brother.name))) {
                    // Handle comma separator
                    if (brother.name.includes(',')) {
                        const parts = brother.name.split(',').map(p => p.trim());
                        if (parts.length >= 2) {
                            brother.name = `${parts[1]} ${parts[0]}`;
                            namesFixed = true;
                        }
                    }
                    // Handle period separator (e.g., "Castillo. JP")
                    else if (brother.name.includes('. ') || brother.name.match(/\.\s*\w/)) {
                        const parts = brother.name.split(/\.\s*/).map(p => p.trim());
                        if (parts.length >= 2 && parts[1]) {
                            brother.name = `${parts[1]} ${parts[0]}`;
                            namesFixed = true;
                        }
                    }
                }
            });
            if (namesFixed) {
                localStorage.setItem('nc_brothers', JSON.stringify(brothers));
            }
            
            // Initialize eligibility and selection state for brothers that don't have it yet
            brothers.forEach(brother => {
                if (brother.isSelectable === undefined) {
                    brother.isSelectable = true;
                }
                if (!brotherEligibility[brother.id]) {
                    brotherEligibility[brother.id] = {};
                    ASSIGNMENT_TYPES.forEach(type => {
                        brotherEligibility[brother.id][type] = true;
                    });
                }
            });
        }

        function snapshotAssignmentState(withMeeting) {
            const snap = {
                assignments: JSON.parse(JSON.stringify(assignments)),
                sundayAssignments: JSON.parse(JSON.stringify(sundayAssignments))
            };
            if (withMeeting) snap.meetingEditorData = JSON.parse(JSON.stringify(meetingEditorData)); // v64: para sa PDF import (pati estudyante)
            return snap;
        }

        function pushAssignmentUndoState(withMeeting) {
            undoStack.push(snapshotAssignmentState(withMeeting));
            if (undoStack.length > 20) {
                undoStack.shift();
            }
        }

        function undoLastAssignmentChange() {
            if (!undoStack.length) {
                alert('No recent assignment change to undo.');
                return;
            }

            const previousState = undoStack.pop();
            assignments = previousState.assignments;
            sundayAssignments = previousState.sundayAssignments;
            if (previousState.meetingEditorData) { meetingEditorData = previousState.meetingEditorData; saveMeetingEditorData(); } // v64
            saveData();
            closeAssignModal();
            render();
        }

        // Get Thursdays belonging to a month based on week-start (Monday).
        // A Thursday belongs to the month where its Monday (start of the week) falls.
        // E.g., if Thursday is July 2 but Monday is June 29, it belongs to June.
        function getThursdaysForMonthByWeekStart(year, month) {
            const thursdays = [];
            const start = new Date(`${year}-${String(month).padStart(2, '0')}-01T12:00:00+08:00`);
            const nextMonth = month === 12 ? 1 : month + 1;
            const nextYear = month === 12 ? year + 1 : year;
            const end = new Date(`${nextYear}-${String(nextMonth).padStart(2, '0')}-04T12:00:00+08:00`);
            
            for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
                if (d.getDay() === 4) { // Thursday
                    // Monday = Thursday - 3 days (using ms to avoid setDate month-rollover issues)
                    const monday = new Date(d.getTime() - 3 * 86400000);
                    if (monday.getMonth() === month - 1 && monday.getFullYear() === year) {
                        const ty = d.getFullYear();
                        const tm = d.getMonth() + 1;
                        const td = d.getDate();
                        thursdays.push(`${ty}-${String(tm).padStart(2, '0')}-${String(td).padStart(2, '0')}`);
                    }
                }
            }
            return thursdays;
        }

        // Get Thursdays in month (using week-start grouping)
        function getThursdaysInMonth() {
            const monthStr = document.getElementById('monthSelect').value;
            const [year, month] = monthStr.split('-').map(Number);
            return getThursdaysForMonthByWeekStart(year, month);
        }

        // Get Sunday for Thursday (next Sunday in Philippine time)
        function getSundayForThursday(thursdayDate) {
            const thursday = new Date(thursdayDate + 'T12:00:00+08:00'); // Philippine time
            const daysUntilSunday = (7 - thursday.getDay()) || 7;
            const sunday = new Date(thursday);
            sunday.setDate(thursday.getDate() + daysUntilSunday);
            
            const year = sunday.getFullYear();
            const month = String(sunday.getMonth() + 1).padStart(2, '0');
            const day = String(sunday.getDate()).padStart(2, '0');
            return `${year}-${month}-${day}`;
        }

        // Check if brother has Sunday assignment
        // v80: ang weekend meeting ay Sabado o Linggo — itinutugma ayon sa LINGGO (Lun–Lin), hindi sa eksaktong petsa
        function hasSundayAssignment(brotherId, thursdayDate) {
            return sundayAssignments.some(sa => sa.brotherId === brotherId && thursdayOfWeek(sa.date) === thursdayDate);
        }
        const WEEKEND_ROLES = {
            talk:   { label: 'Public talk', short: '🎤 Talk', talk: true },
            away:   { label: 'Public talk (away)', short: '🎤 Away', talk: true },
            chair:  { label: 'Chairman', short: 'Chairman' },
            wt:     { label: 'Watchtower Reader', short: 'WT Reader' },
            prayer: { label: 'Prayer', short: 'Prayer' },
            other:  { label: 'Weekend part', short: 'Weekend' }
        };
        function weekendRoleOf(e) { return WEEKEND_ROLES[e && e.role] ? e.role : 'other'; }
        function weekendEntriesInWeek(thursdayDate, brotherId) {
            return sundayAssignments.filter(sa => thursdayOfWeek(sa.date) === thursdayDate && (!brotherId || sa.brotherId === brotherId));
        }
        function weekdayShort(d) { return new Date(d + 'T12:00:00+08:00').toLocaleDateString('en-US', { weekday: 'short' }); }
        // petsa ng weekend meeting sa linggong ito: mula sa mga naka-import, o ayon sa setting (default Linggo)
        function weekendDateFor(thursdayDate) {
            const all = weekendEntriesInWeek(thursdayDate);
            const pdf = all.find(e => e.source === 'pdf');
            if (pdf) return pdf.date;                       // mula sa Public Talk Schedule
            if (Number.isInteger(meetingSettings.weekendDay)) {  // natutunan sa import (6 = Sabado)
                const wd = meetingSettings.weekendDay;
                return addDaysISO(thursdayDate, wd === 0 ? 3 : wd - 4);
            }
            return all[0] ? all[0].date : addDaysISO(thursdayDate, 3); // lumang manual na marka / Linggo
        }
        // v80: may public talk ba siya sa Sabadong kasunod O Sabadong nauna sa midweek meeting na ito?
        function publicTalkNear(brotherId, thursdayDate) {
            const prev = addDaysISO(thursdayDate, -7);
            const meet = meetingISO(thursdayDate);
            const hits = sundayAssignments.filter(sa => sa.brotherId === brotherId && WEEKEND_ROLES[weekendRoleOf(sa)].talk &&
                (thursdayOfWeek(sa.date) === thursdayDate || thursdayOfWeek(sa.date) === prev));
            if (!hits.length) return null;
            const ms = d => new Date(d + 'T12:00:00+08:00').getTime();
            const best = hits.map(e => ({ e, days: Math.round((ms(e.date) - ms(meet)) / 86400000) }))
                .sort((a, b) => Math.abs(a.days) - Math.abs(b.days))[0];
            return { date: best.e.date, role: weekendRoleOf(best.e), days: best.days, title: best.e.title || '' };
        }
        function publicTalkText(pt) {
            const when = `${weekdayShort(pt.date)} ${shortDate(pt.date)}`;
            const rel = pt.days === 0 ? 'the same day' : `${Math.abs(pt.days)} day${Math.abs(pt.days) === 1 ? '' : 's'} ${pt.days < 0 ? 'before' : 'after'} this meeting`;
            return `${pt.role === 'away' ? 'Public talk (away)' : 'Public talk'} ${when} — ${rel}`;
        }
        function confirmPublicTalk(brotherId, type, date) {
            if (type !== '10 mins talk') return true;
            const pt = publicTalkNear(brotherId, date);
            if (!pt) return true;
            const b = brothers.find(x => x.id === brotherId);
            return confirm(`${b ? b.name : 'This brother'} has a ${publicTalkText(pt).replace(/^Public talk/, 'public talk')}.\n\nThe 10-min talk is usually given to someone else that week. Assign anyway?`);
        }

        // Toggle Sunday assignment
function toggleSundayAssignment(brotherId, thursdayDate) {
            pushAssignmentUndoState();
            // v80: lahat ng tungkulin niya sa weekend na ito (kasama ang naka-import) ay inaalis; kung wala, magdadagdag
            const mine = weekendEntriesInWeek(thursdayDate, brotherId);
            if (mine.length) {
                const ids = new Set(mine.map(e => e.id));
                sundayAssignments = sundayAssignments.filter(sa => !ids.has(sa.id));
            } else {
                sundayAssignments.push({ id: `sunday-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, brotherId, date: weekendDateFor(thursdayDate), role: 'other' });
            }
            saveData();
            render();
        }
        function setWeekendRole(brotherId, thursdayDate, role) {
            if (!WEEKEND_ROLES[role]) return;
            const mine = weekendEntriesInWeek(thursdayDate, brotherId);
            if (!mine.length) return;
            pushAssignmentUndoState();
            const keep = mine[0];
            const drop = new Set(mine.slice(1).map(e => e.id));
            sundayAssignments = sundayAssignments.filter(sa => !drop.has(sa.id));
            keep.role = role;
            if (!WEEKEND_ROLES[role].talk) delete keep.title;
            saveData();
            render();
        }

        // Check availability
        function checkAvailability(brotherId, date, assignmentType) {
            const [year, month] = date.split('-');
            const monthKey = `${year}-${month}`;
            
            const monthAssignments = assignments.filter(a => 
                a.brotherId === brotherId && a.date.startsWith(monthKey)
            );
            
            const hasSunday = hasSundayAssignment(brotherId, date);
            const warnings = [];
            
            if (hasSunday) {
                const we = weekendEntriesInWeek(date, brotherId);
                warnings.push(`Has a weekend assignment this week — ${[...new Set(we.map(e => WEEKEND_ROLES[weekendRoleOf(e)].label))].join(', ')} (${weekdayShort(we[0].date)} ${shortDate(we[0].date)})`);
            }
            
            if (monthAssignments.length >= 1) {
                warnings.push('Already has 1 midweek assignment this month');
            }
            
            if (monthAssignments.length >= 2) {
                warnings.push('⚠️ STRICT WARNING: already 2 midweek assignments this month');
            }

            // New: enforce hard limit of 3 per month
            if (monthAssignments.length >= 3) {
                warnings.push('✋ MAX: already 3 midweek assignments this month');
                return {
                    canAssign: false,
                    warnings,
                    status: 'blocked'
                };
            }
            
            return {
                canAssign: true, // Allow assignment unless blocked by limit
                warnings,
                status: monthAssignments.length === 0 && !hasSunday ? 'available' : 
                        monthAssignments.length === 1 || hasSunday ? 'warning' : 'warning'
            };
        }

        function isSelectableForAssignment(brother) {
            return !!brother && brother.isSelectable !== false && !brother.departed; // v76: lumipat na → hindi na mapipili
        }

        // Add: compute smart suggestions for a date+type used by the Assign modal
        function getSuggestionsForSlot(date, type, opts = {}) {
            const suggestions = [];
            const stuMap = studentTabPartsByName();
            const [year, month] = date.split('-');
            const monthKey = `${year}-${month}`;

            // total assignments across all brothers for averaging
            const totalAssigned = assignments.length;
            const avgAssignments = totalAssigned / Math.max(1, brothers.length);

            // v15: karaniwang bilang ng ganitong bahagi sa mga puwedeng gumanap — batayan ng ★ quota
            const typePool = brothers.filter(b => isSelectableForAssignment(b) && brotherEligibility[b.id]?.[type] !== false &&
                !(requiresElder(date, type) && getBrotherCategory(b) !== 'Elder') && categoryAllowsType(b, type) && !(type === 'CBS Reader' && getBrotherCategory(b) === 'Elder'));
            const typeWeight = b => brotherLoad(b) * brotherPref(b, type);
            const typeUnit = typePool.length ? typePool.reduce((s, b) => s + assignments.filter(a => a.brotherId === b.id && a.type === type && a.date !== date).length, 0) / Math.max(1e-9, typePool.reduce((s, b) => s + typeWeight(b), 0)) : 0;

            brothers.forEach(brother => {
                if (!isSelectableForAssignment(brother)) return;

                // skip if marked ineligible for this type
                if (brotherEligibility[brother.id]?.[type] === false) return;

                // S-38 ¶16, ¶17, ¶25: elder lang ang Chairman, CBS konduktor, at Lokal na Pangangailangan
                if (requiresElder(date, type) && getBrotherCategory(brother) !== 'Elder') return;

                // v10: ang may tag na "Brother" (hindi Elder/MS) ay CBS Reader lang
                if (!categoryAllowsType(brother, type)) return;
                // v12: CBS Reader = MS at Brothers lang; MS sa 10-min talk = hanggang N bawat buwan
                if (roleRuleViolation(brother, date, type)) return;

                // skip if already reached monthly limit
                const monthAssignments = assignments.filter(a => a.brotherId === brother.id && a.date.startsWith(monthKey)).length;
                if (monthAssignments >= 3) return;

                const availability = checkAvailability(brother.id, date, type);
                // only show brothers that can be assigned (we still surface warnings)
                if (!availability.canAssign) return;

                // base score
                let score = 100;

                // penalties from availability warnings
                availability.warnings.forEach(warning => {
                    if (warning.toLowerCase().includes('weekend assignment')) score -= 20;
                    if (warning.toLowerCase().includes('1 thursday')) score -= 15;
                    if (warning.toLowerCase().includes('strict warning')) score -= 35;
                });

                // per-type fairness: penalize by how many times this brother ALREADY has this type
                const sameTypeCount = assignments.filter(a => a.brotherId === brother.id && a.type === type).length;
                score -= sameTypeCount * 30;

                // still slightly discourage repeating the immediately-previous assignment type
                const allBrotherAssignments = assignments.filter(a => a.brotherId === brother.id).sort((a, b) => new Date(b.date) - new Date(a.date));
                if (allBrotherAssignments.length > 0 && allBrotherAssignments[0].type === type) {
                    score -= 10;
                }

                // bonus if never had this type
                const hasHadThisType = assignments.some(a => a.brotherId === brother.id && a.type === type);
                if (!hasHadThisType) score += 20;

                // fairness: prefer brothers with fewer total assignments
                const totalForBrother = assignments.filter(a => a.brotherId === brother.id).length;
                if (totalForBrother < avgAssignments) score += 15;
                else if (totalForBrother > avgAssignments * 1.5) score -= 15;

                // Pagitan (v6): iwasan ang magkasunod na linggo
                const sp = getSpacingInfo(brother.id, date, type, stuMap);
                score -= sp.penalty;

                // v15: Load (½, ⅓) — mas mabigat ang bilang ng bawat bahagi niya sa Assignments tab, kaya mas madalang siyang mapili.
                //      Preferred part (★×2, ×3) — sa uring iyon, mas magaan ang bilang ng bahagi niya, kaya mas madalas.
                const load = brotherLoad(brother), pref = brotherPref(brother, type);
                const typeCount = assignments.filter(a => a.brotherId === brother.id && a.type === type && a.date !== date).length;
                // ★ quota: kung kulang pa siya sa inaasahang dami (pref × karaniwan), uunahin; kapag naabot, normal na ulit
                const prefDue = pref > 1 && typeCount + 1 <= typeUnit * typeWeight(brother) + 1e-9;
                const effGrid = totalForBrother;
                const famRecent = assignments.filter(a => a.brotherId === brother.id && partFamily(a.type) === partFamily(type) && a.date !== date && weeksBetween(a.date, date) <= 13).length;
                const loadNotes = [];
                if (load < 1) loadNotes.push(`Light load ${loadLabel(load)}${brother.loadReason ? ` — ${brother.loadReason}` : ''}`);
                if (pref > 1) loadNotes.push(`★ Preferred for ${typeLabel(type)} ×${pref}${prefDue ? ' — due' : ' — already has his share for now'}`);

                // v80: 10-min talk — iwasan ang may public talk sa Sabadong katabi (wala sa auto-assign; sa Assign window, nasa hulihan)
                const ptNear = type === '10 mins talk' ? publicTalkNear(brother.id, date) : null;
                const awayR = brotherAwayOn(brother, date); // v81: hindi available sa araw na iyon
                if ((ptNear || awayR) && !opts.includeAvoided) return;
                suggestions.push({
                    brother,
                    avoid: !!(ptNear || awayR),
                    score: Math.max(0, Math.min(100, Math.round(awayR ? score - 60 : ptNear ? score - 40 : score))),
                    totalAssignments: totalForBrother,
                    // rank = atas sa Assignments tab (÷ load) + Students tab + parehong uri sa ±13 linggo (para iba-iba ang atas),
                    //        bawas ang MS preference sa Spiritual Gems at ang ★ preference
                    rank: effGrid / load + (stuMap[normalizeBrotherName(brother.name)] || []).length + MONTH_REPEAT_WEIGHT * sp.monthRep
                        + SAME_TYPE_WEIGHT * (pref > 1 ? 0 : famRecent)
                        - (type === 'Espiritual na Hiyas' && getBrotherCategory(brother) === 'MS' ? MS_GEMS_PREFERENCE : 0)
                        - (prefDue ? PREF_RANK_BONUS : 0),
                    tier: sp.tier,
                    monthRep: sp.monthRep,
                    warnings: [...(awayR ? [`🚫 ${awayText(awayR)}`] : []), ...(ptNear ? [`🎤 ${publicTalkText(ptNear)} — avoid for the 10-min talk`] : []), ...sp.notes, ...loadNotes, ...availability.warnings]
                });
            });

            // Una: pagitan (tier 0 = walang bahagi sa katabing linggo, 1 = may ibang bahagi sa katabing linggo,
            // 2 = parehong atas sa magkasunod na linggo). Pagkatapos: pinakakaunting total, saka score.
            suggestions.sort((a, b) => {
                if (!!a.avoid !== !!b.avoid) return a.avoid ? 1 : -1; // v80
                if (a.tier !== b.tier) return a.tier - b.tier;
                // v16: iwasan ang parehong bahagi sa magkasunod na buwan
                if (Math.abs(a.rank - b.rank) > 1e-9) return a.rank - b.rank; // = total, pero mas inuuna ang MS sa Spiritual Gems
                if (a.score !== b.score) return b.score - a.score;
                // v15: kapag pantay, random habang nag-a-auto-assign; kung hindi, alphabetical
                if (gridShuffleKey) return (gridShuffleKey[a.brother.id] ?? 0.5) - (gridShuffleKey[b.brother.id] ?? 0.5);
                return a.brother.name.localeCompare(b.brother.name);
            });

            return suggestions;
        }

        // Import brothers


        // Convert "LastName, FirstName" or "LastName. FirstName" to "FirstName LastName"
        function formatName(name) {
            if (name.includes(',')) {
                const parts = name.split(',').map(p => p.trim());
                if (parts.length >= 2) {
                    return `${parts[1]} ${parts[0]}`;
                }
            }
            // Handle period separator (e.g., "Castillo. JP")
            if (name.includes('. ') || name.match(/\.\s*\w/)) {
                const parts = name.split(/\.\s*/).map(p => p.trim());
                if (parts.length >= 2 && parts[1]) {
                    return `${parts[1]} ${parts[0]}`;
                }
            }
            return name;
        }

        // Fix all existing names to "FirstName LastName" format


        // Remove brother
function removeBrother(id) {
            const b = brothers.find(x => x.id === id);
            if (!b) return;
            const p = findRosterPersonForBrother(b);
            const today = manilaTodayISO();
            const hasPast = assignments.some(a => a.brotherId === id && meetingISO(a.date) < today) ||
                sundayAssignments.some(a => a.brotherId === id && a.date < today);
            // v76: may nagampanan na o nasa Roster → pareho sa pag-alis sa Roster (nananatili ang nakaraan)
            if (hasPast || p) { moveAwayEverywhere(p ? p.id : null, id); return; }
            if (!confirm(`Delete ${b.name}?\n\nHe has no past parts, so he is removed completely (including any upcoming ones).`)) return;
            brothers = brothers.filter(x => x.id !== id);
            assignments = assignments.filter(a => a.brotherId !== id);
            sundayAssignments = sundayAssignments.filter(a => a.brotherId !== id);
            delete brotherEligibility[id];
            saveData();
            render();
        }
        
        // Toggle eligibility
        function toggleEligibilityPanel(brotherId) {
            expandedEligibilityId = expandedEligibilityId === brotherId ? null : brotherId;
            renderAssignmentSelectionModal();
        }

        function toggleEligibility(brotherId, assignmentType) {
            if (!brotherEligibility[brotherId]) {
                brotherEligibility[brotherId] = {};
            }
            brotherEligibility[brotherId][assignmentType] = !brotherEligibility[brotherId][assignmentType];
            saveData();
            render();
            renderAssignmentSelectionModal();
        }

        function showAssignmentSelectionModal() {
            renderAssignmentSelectionModal();
            document.getElementById('assignmentSelectionModal').classList.remove('hidden');
            document.body.classList.add('modal-open');
        }

        function closeAssignmentSelectionModal() {
            document.getElementById('assignmentSelectionModal').classList.add('hidden');
            document.body.classList.remove('modal-open');
        }

        function renderAssignmentSelectionModal() {
            const container = document.getElementById('assignmentSelectionContent');
            if (!container) return;

            if (brothers.length === 0) {
                container.innerHTML = '<p class="text-gray-500 text-center py-8">No brothers yet. Add names to start managing assignment selection.</p>';
                return;
            }

            const sortedBrothers = brothers.filter(b => !b.departed).sort((a, b) => a.name.localeCompare(b.name)); // v77: nakatago ang lumipat
            let html = '<div class="space-y-3">';

            sortedBrothers.forEach(brother => {
                // v76: lumipat na — maikling hilera lang, may ↩ Restore
                if (brother.departed) {
                    const e = movedArchive().find(x => x.brotherId === brother.id);
                    const past = assignments.filter(a => a.brotherId === brother.id).length;
                    html += `<div class="rounded-xl border border-gray-200 p-3 bg-gray-50 opacity-80"><div class="flex items-center justify-between gap-3">
                        <div><div class="font-semibold text-gray-500">${escHtml(brother.name)}</div>
                        <div class="text-xs text-gray-500">Moved to another congregation on ${shortDate(brother.departed)} • ${past} past part(s) kept</div></div>
                        ${e ? `<button onclick="restoreMovedAway('${e.id}')" class="px-3 py-2 rounded-lg text-sm font-semibold bg-gray-200 text-gray-700">↩ Restore</button>` : ''}
                    </div></div>`;
                    return;
                }
                const selected = isSelectableForAssignment(brother);
                const elig = brotherEligibility[brother.id] || {};
                const eligibleCount = ASSIGNMENT_TYPES.filter(t => elig[t] !== false && !(requiresElder(null, t) && getBrotherCategory(brother) !== 'Elder') && categoryAllowsType(brother, t) && !(t === 'CBS Reader' && getBrotherCategory(brother) === 'Elder')).length;
                const isExpanded = expandedEligibilityId === brother.id;
                html += `<div class="rounded-xl border border-gray-200 p-3">
                    <div class="flex items-center justify-between gap-3">
                        <div>
                            ${editingBrotherId === brother.id ? `<div class="bro-edit">
                                <input id="editBrotherName" value="${escHtml(brother.name)}" onkeydown="if(event.key==='Enter')saveBrotherRename('${brother.id}');if(event.key==='Escape')cancelBrotherRename()">
                                <button class="btn-primary text-sm" onclick="saveBrotherRename('${brother.id}')">💾 Save</button>
                                <button class="btn-secondary text-sm" onclick="cancelBrotherRename()">Cancel</button></div>`
                            : `<div class="font-semibold text-gray-900">${escHtml(brother.name)}
                                <button class="stu-x" title="Rename" onclick="startBrotherRename('${brother.id}')">✏️</button>
                                ${findRosterPersonForBrother(brother) ? '' : `<span class="bro-unlinked" title="No one in the Students-tab Roster has this exact name, so his Students-tab parts (Bible reading, student parts) are not counted for spacing/fairness here. Rename to match the Roster.">⚠ not in Roster</span>`}</div>`}
                            <div class="text-xs text-gray-500">${selected ? 'Included in assignment picks' : 'Excluded from assignment picks'} • ${getBrotherCategory(brother)}${loadTags(brother)}${awayBadge(brotherAwayRanges(brother))}</div>
                        </div>
                        <div class="flex gap-2">
                            <button onclick="toggleBrotherAssignmentSelection('${brother.id}')" class="px-3 py-2 rounded-lg text-sm font-semibold ${selected ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-200 text-gray-700'}">
                                ${selected ? 'Included' : 'Excluded'}
                            </button>
                            <button onclick="openAwayEditor('b', '${brother.id}')" class="px-3 py-2 rounded-lg text-sm font-semibold bg-gray-100 text-gray-700" title="Not available on some dates">🗓 Away</button>
                            <button onclick="removeBrother('${brother.id}')" class="px-3 py-2 rounded-lg text-sm font-semibold bg-red-100 text-red-700" title="Delete brother">
                                🗑️ Delete
                            </button>
                        </div>
                    </div>
                    ${awayEditing && awayEditing.kind === 'b' && awayEditing.id === brother.id ? renderAwayEditor('b', brother.id) : ''}
                    ${renderLoadControls(brother)}
                    <div class="flex items-center justify-between gap-3 mt-2">
                        <div class="text-xs text-gray-600">Eligible for ${eligibleCount}/${ASSIGNMENT_TYPES.length} types${Object.keys(brother.prefer || {}).length ? ` • ★ ${Object.entries(brother.prefer).map(([t, v]) => `${typeLabel(t)} ×${v}`).join(', ')}` : ''}</div>
                        <button onclick="toggleEligibilityPanel('${brother.id}')" class="px-3 py-1 rounded-lg text-sm font-semibold bg-gray-100 text-gray-700">
                            ⚙️ Eligibility ${isExpanded ? '▲' : '▼'}
                        </button>
                    </div>
                    ${isExpanded ? `
                    <div class="mt-3 pt-3 border-t border-gray-200 grid grid-cols-2 gap-2">
                        ${ASSIGNMENT_TYPES.map(type => {
                            const broLock = !categoryAllowsType(brother, type);
                            const readerLock = !broLock && type === 'CBS Reader' && getBrotherCategory(brother) === 'Elder';
                            const locked = broLock || readerLock || (requiresElder(null, type) && getBrotherCategory(brother) !== 'Elder');
                            return locked ? `
                        <label class="flex items-center gap-2 p-2 rounded text-sm text-gray-400" title="${broLock ? 'Brothers (not Elder/MS): CBS Reader only' : readerLock ? 'CBS Reader goes to ministerial servants and brothers' : 'S-38: elder only'}">
                            <input type="checkbox" disabled class="w-4 h-4">
                            <span>${typeLabel(type)} <em>(${broLock ? 'not for Brothers' : readerLock ? 'MS & Brothers only' : 'elder only'})</em></span>
                        </label>` : `
                        <div class="flex items-center gap-2 p-2 rounded hover:bg-gray-100 text-sm">
                            <label class="flex items-center gap-2 cursor-pointer flex-1">
                            <input type="checkbox" ${elig[type] !== false ? 'checked' : ''} onchange="toggleEligibility('${brother.id}', '${type}')" class="w-4 h-4">
                            <span>${typeLabel(type)}</span></label>
                            <select class="pref-select" title="★ Preferred: gets this part more often" onchange="setBrotherPref('${brother.id}', '${type}', this.value)" ${elig[type] === false ? 'disabled' : ''}>
                                ${[1, 2, 3].map(v => `<option value="${v}" ${brotherPref(brother, type) === v ? 'selected' : ''}>${v === 1 ? '—' : '★ ×' + v}</option>`).join('')}
                            </select>
                        </div>`;
                        }).join('')}
                    </div>` : ''}
                </div>`;
            });

            html += '</div>';
            container.innerHTML = html;
        }

        function toggleBrotherAssignmentSelection(brotherId) {
            const brother = brothers.find(b => b.id === brotherId);
            if (!brother) return;

            brother.isSelectable = brother.isSelectable === false ? true : false;
            saveData();
            render();
            renderAssignmentSelectionModal();
        }

        function addNameToAssignmentSelection() {
            const input = document.getElementById('assignmentSelectionName');
            const categorySelect = document.getElementById('assignmentSelectionCategory');
            const name = (input?.value || '').trim();
            if (!name) return;

            const formattedName = formatName(name);
            const selectedCategory = categorySelect?.value || 'Elder';
            const existingBrother = brothers.find(b => b.name.toLowerCase() === formattedName.toLowerCase());

            if (existingBrother) {
                existingBrother.isSelectable = true;
                existingBrother.category = selectedCategory;
                saveData();
                render();
                renderAssignmentSelectionModal();
                input.value = '';
                return;
            }

            const newId = `brother-${Date.now()}-${Math.random()}`;
            brothers.push({
                id: newId,
                name: formattedName,
                isSelectable: true,
                category: selectedCategory
            });
            brotherEligibility[newId] = {};
            ASSIGNMENT_TYPES.forEach(type => {
                brotherEligibility[newId][type] = true;
            });

            saveData();
            render();
            renderAssignmentSelectionModal();
            input.value = '';
        }

        // Show assign modal (enhanced with ranked suggestions + search)
        function showAssignModal(date, type) {
            if (!date || !type) {
                console.error('Invalid date or type for assign modal');
                return;
            }

            selectedDate = date;
            selectedType = type;

            const dateObj = new Date(dispISO(date) + 'T12:00:00+08:00'); // v68: araw ng pulong
            document.getElementById('assignModalTitle').textContent = `Assign: ${typeLabel(type)}`;
            document.getElementById('assignModalDate').textContent = `${dateObj.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}`;

            // Clear search and render suggestions
            const searchInput = document.getElementById('assignSearch');
            if (searchInput) searchInput.value = '';
            
            // Render suggestions (this will populate the modal)
            renderAssignModalSuggestions('');

            document.getElementById('assignModal').classList.remove('hidden');
            document.body.classList.add('modal-open');
            
            // Focus search input for immediate filtering
            setTimeout(() => searchInput && searchInput.focus(), 100);
        }

        // Render assign modal suggestions filtered by searchTerm
        function renderAssignModalSuggestions(searchTerm = '') {
            const date = selectedDate;
            const type = selectedType;
            if (!date || !type) return;

            const suggestions = getSuggestionsForSlot(date, type, { includeAvoided: true }) || [];
            const q = (searchTerm || '').trim().toLowerCase();

            let html = '';
            let visibleCount = 0;

            if (suggestions.length === 0) {
                html = '<div class="text-center py-8"><p class="text-gray-500">No eligible brothers available for this assignment.</p></div>';
            } else {
                suggestions.forEach((sug, idx) => {
                    if (q && !sug.brother.name.toLowerCase().includes(q)) return;

                    const availability = checkAvailability(sug.brother.id, date, type);
                    const isRecommended = idx === 0 && sug.score >= 70 && sug.tier === 0 && !sug.monthRep && !sug.avoid;

                    const [year, month] = date.split('-');
                    const monthCount = assignments.filter(a => a.brotherId === sug.brother.id && a.date.startsWith(`${year}-${month}`)).length;
                    const capacityLeft = Math.max(0, 3 - monthCount);

                    if (sug.tier === 2 || sug.avoid) availability.status = 'blocked-ish';
                    const borderClass = availability.status === 'available' && sug.tier === 0 ? 'border-emerald-300' :
                                       availability.status === 'blocked-ish' ? 'border-red-300' :
                                       availability.status === 'warning' ? 'border-amber-300' : 'border-red-300';
                    const bgClass = availability.status === 'available' && sug.tier === 0 ? 'bg-emerald-50' :
                                   availability.status === 'blocked-ish' ? 'bg-red-50' :
                                   availability.status === 'warning' ? 'bg-amber-50' : 'bg-red-50';

                    html += `<div class="border rounded-md p-3 md:p-4 mb-2 flex flex-col md:flex-row md:items-center md:justify-between gap-3 ${borderClass} ${bgClass}">
                        <div class="flex-1 min-w-0 text-sm">
                            <div class="flex items-center gap-2 mb-1">
                                <div class="font-bold text-gray-900 truncate">${sug.brother.name}</div>
                                ${isRecommended ? '<span class="badge-recommended flex-shrink-0">⭐ Recommended</span>' : ''}
                            </div>
                            <div class="text-xs text-gray-600 mb-2">
                                Capacity: <strong class="text-gray-800">${capacityLeft}/3</strong> • Total: <strong>${sug.totalAssignments}</strong>
                            </div>
                            ${sug.warnings.length ? `<div class="text-xs text-amber-700 space-y-1">${sug.warnings.map(w => '⚠️ '+w).join('<br>')}</div>` : ''}
                        </div>

                        <div class="flex items-center gap-2 flex-shrink-0">
                            <div class="text-center">
                                <div class="text-sm font-bold text-gray-700">${sug.score}%</div>
                                <div class="text-xs text-gray-500">Score</div>
                            </div>
                            <button onclick="assignBrother('${date}', '${type}', '${sug.brother.id}')" 
                                ${!availability.canAssign ? 'disabled' : ''} 
                                class="btn-primary text-sm px-3 py-2">
                                Assign
                            </button>
                        </div>
                    </div>`;
                    visibleCount++;
                });

                if (visibleCount === 0 && q) {
                    html = '<div class="text-center py-6"><p class="text-gray-500">No brothers match your search.</p></div>';
                }
            }

            document.getElementById('assignModalContent').innerHTML = html;
        }

        function closeAssignModal() {
            document.getElementById('assignModal').classList.add('hidden');
            selectedDate = null;
            selectedType = null;
            document.body.classList.remove('modal-open');
        }

        // Assign brother
        function assignBrother(date, type, brotherId) {
            pushAssignmentUndoState();

            // If removing assignment for single-slot: brotherId === null
            if (brotherId === null) {
                // remove existing assignment (single-slot) for that date & type
                assignments = assignments.filter(a => !(a.date === date && a.type === type));
                saveData();
                render();
                return;
            }

            // S-38: kumpirmahin kapag hindi elder sa Chairman/CBS
            if (!checkBrotherRule(brotherId, type)) return;
                if (!confirmElderOnly(brotherId, type, date)) return;
                if (!confirmRoleRule(brotherId, type, date)) return;
                if (!confirmSpecialWeek(date, type)) return;
                if (!confirmSpacing(brotherId, date, type)) return;
                if (!confirmPublicTalk(brotherId, type, date)) return; // v80
                if (!confirmAway(brotherId, date)) return; // v81

            // For adding: verify limit (3 per month) before pushing
            const [year, month] = date.split('-');
            const monthKey = `${year}-${month}`;
            const monthCount = assignments.filter(a => a.brotherId === brotherId && a.date.startsWith(monthKey)).length;

            if (monthCount >= 3) {
                alert('Cannot assign — this brother already has 3 assignments this month.');
                return;
            }

            // Special-case Pamumuhay: allow up to 2 brothers (append, don't overwrite)
            if (type === 'Pamumuhay') {
                // Prevent duplicate same brother for same slot
                const exists = assignments.some(a => a.date === date && a.type === type && a.brotherId === brotherId);
                if (!exists) {
                    assignments.push({
                        id: `assignment-${Date.now()}-${Math.random()}`,
                        date,
                        type,
                        brotherId,
                        slot: nextPamumuhaySlot(date) // v62
                    });
                }
            } else {
                // Regular single-slot assignment: replace existing assignment for that slot
                assignments = assignments.filter(a => !(a.date === date && a.type === type));
                if (brotherId) {
                    assignments.push({
                        id: `assignment-${Date.now()}-${Math.random()}`,
                        date,
                        type,
                        brotherId
                    });
                }
            }

            saveData();
            closeAssignModal();
            render();
        }

        // Remove a specific assignment by its id (used for Pamumuhay removal)
        function removeAssignmentById(id) {
            pushAssignmentUndoState();
            assignments = assignments.filter(a => a.id !== id);
            saveData();
            render();
        }

        // Improve view button toggling to use simple classes (keeps UI consistent)
        function switchView(view) {
            currentView = view;
            // Hide all views
            document.getElementById('gridView').classList.add('hidden');
            document.getElementById('pdfEditorView').classList.add('hidden');
            document.getElementById('sundayView').classList.add('hidden');
            document.getElementById('studentsView').classList.add('hidden');
            document.getElementById('fairnessView').classList.add('hidden');

            // Reset button styles
            document.getElementById('gridBtn').className = 'btn-secondary';
            document.getElementById('pdfEditorBtn').className = 'btn-secondary';
            document.getElementById('sundayBtn').className = 'btn-secondary';
            document.getElementById('studentsBtn').className = 'btn-secondary';
            document.getElementById('fairnessBtn').className = 'btn-secondary';

            // Show selected view and highlight button
            if (view === 'grid') {
                document.getElementById('gridView').classList.remove('hidden');
                document.getElementById('gridBtn').className = 'btn-primary';
                populateGridTypeDropdown();
                renderMonthScrollPills();
            } else if (view === 'pdfEditor') {
                document.getElementById('pdfEditorView').classList.remove('hidden');
                document.getElementById('pdfEditorBtn').className = 'btn-primary';
            } else if (view === 'sunday') {
                document.getElementById('sundayView').classList.remove('hidden');
                document.getElementById('sundayBtn').className = 'btn-primary';
            } else if (view === 'students') {
                document.getElementById('studentsView').classList.remove('hidden');
                document.getElementById('studentsBtn').className = 'btn-primary';
            } else if (view === 'fairness') {
                document.getElementById('fairnessView').classList.remove('hidden');
                document.getElementById('fairnessBtn').className = 'btn-primary';
            }
            render();
        }

        // Render
        function render() {
            if (currentView === 'grid') {
                renderGrid();
            } else if (currentView === 'pdfEditor') {
                renderPdfEditor();
            } else if (currentView === 'sunday') {
                renderSundayView();
            } else if (currentView === 'students') {
                renderStudentsView();
            } else if (currentView === 'fairness') {
                renderFairnessView();
            }
        }

        // Clear all assignments
        function clearAllAssignments() {
            if (!confirm('Are you sure you want to clear ALL assignments? This cannot be undone.')) return;
            pushAssignmentUndoState();
            assignments = [];
            saveData();
            render();
        }

        function startAutoAssign() {
            if (brothers.length === 0) { alert('No brothers yet. Add Elders/MS in the Students tab Roster, or in Manage Selection.'); return; }
            const range = getAutoRange('grid');
            const monthNames = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

            // Simulate by temporarily pushing accepted proposals into `assignments`
            // so the existing scoring engine accounts for prior picks (limits, fairness,
            // same-type penalty). We roll back before showing the preview — nothing saved.
            const originalAssignments = JSON.parse(JSON.stringify(assignments));
            const proposed = [];   // {date, type, brotherId, brotherName, score, monthLabel, dateLabel}
            const autoFrom = thursdayOfWeek(manilaTodayISO()); // v11: hindi pinupunan ang mga lumipas na linggo
            let unfilled = 0, tbaLocalNeeds = 0;
            gridShuffleKey = Object.fromEntries(brothers.map(b => [b.id, Math.random()])); // v15: bagong shuffle bawat takbo

            // v13: ang mga buwang pinili sa "Auto-assign from … to …"
            range.months.forEach(([selectedYear, month]) => {
                const thursdays = getThursdaysForMonthByWeekStart(selectedYear, month);
                const mk = `${selectedYear}-${String(month).padStart(2, '0')}`;
                thursdays.forEach(date => {
                    AUTO_FILL_ORDER.forEach(type => {
                        if (date < autoFrom) return; // lumipas na
                        if (!isSlotActive(date, type)) return; // walang pulong, o CBS kapag dalaw ng CO
                        // v58: punuin ang LAHAT ng Living-as-Christians na bahagi sa linggo (dati, ang una lang)
                        // v62: bawat bakanteng slot, MALIBAN sa Lokal na Pangangailangan — iyon ay laging TBA (ang mga elder ang magpapasiya)
                        const need = type === 'Pamumuhay' ? livingSlotCount(date) : 1;
                        if (type === 'Pamumuhay') for (let k = 0; k < need; k++) if (isLocalNeedsSlot(date, k) && !pamAssignmentAt(date, k)) tbaLocalNeeds++;
                        const hasRoom = () => type === 'Pamumuhay' ? nextAutoLivingSlot(date) >= 0 : !assignments.some(a => a.date === date && a.type === type);
                        for (let guard = 0; guard < 6 && hasRoom(); guard++) {
                            const slot = type === 'Pamumuhay' ? nextAutoLivingSlot(date) : undefined;
                            // Brothers already assigned/proposed on this SAME date (any type) — avoid double-booking in one week
                            const takenThisDate = new Set(assignments.filter(a => a.date === date).map(a => a.brotherId));
                            const free = s => !takenThisDate.has(s.brother.id);
                            const suggestions = getSuggestionsForSlot(date, type) || [];
                            // v58: sanayin ang MS — 10-min talk hanggang msTalkMax bawat buwan (hindi magkasunod),
                            // v59: at msLivingMin na MS sa 15-min na Living as Christians (hindi sa Local Needs o bahaging pang-elder);
                            //      lampas doon, hindi na MS (roleRuleViolation). Ang mas maiikling bahagi ay bukas sa MS.
                            const msDue = (type === '10 mins talk' && msCountInMonth(mk, type) < msTalkCap()) ||
                                (type === 'Pamumuhay' && !requiresElder(date, type) && !isShortLivingSlot(date, nextPamumuhaySlot(date)) && msCountInMonth(mk, type) < msLivingTarget()) ||
                                // v61: dalawang bahagi sa Living as Christians — isang MS (sa bahaging puwede sa MS), isang elder
                                (type === 'Pamumuhay' && need >= 2 && !requiresElder(date, type) && msLivingOnDate(date) === 0 &&
                                    (isShortLivingSlot(date, nextPamumuhaySlot(date)) || msCountInMonth(mk, type) < msLivingTarget()));
                            let pick = null, why = '';
                            if (msDue) {
                                const ms = suggestions.filter(s => free(s) && getBrotherCategory(s.brother) === 'MS');
                                // MS na walang bahagi sa katabing pulong muna; ang may katabi ay kapag wala nang ibang linggo sa buwan para dito
                                const needMS = (type === '10 mins talk' ? msTalkCap() : msLivingTarget()) - msCountInMonth(mk, type);
                                const later = thursdays.filter(d2 => d2 > date && d2 >= autoFrom && isSlotActive(d2, type) && (() => {
                                    if (type !== 'Pamumuhay') return !assignments.some(a => a.date === d2 && a.type === type);
                                    const n2 = nextAutoLivingSlot(d2);
                                    return n2 >= 0 && !isElderLivingSlot(d2, n2) && !isShortLivingSlot(d2, n2);
                                })()).length;
                                const roomLater = type === '10 mins talk' ? Math.ceil(later / 2) : later; // hindi puwedeng magkasunod ang talk ng MS
                                pick = ms.find(s => s.tier === 0) || (needMS > roomLater ? ms.find(s => s.tier <= 1) : null) || null;
                                if (pick) why = 'MS training';
                            }
                            if (!pick) pick = suggestions.find(free);
                            if (!pick) { unfilled++; break; }

                            // Record proposal + temporarily commit for fairness in subsequent slots
                            const tmp = { id: `tmp-${Date.now()}-${Math.random()}`, date, type, brotherId: pick.brother.id };
                            if (slot !== undefined) tmp.slot = slot;
                            assignments.push(tmp);
                            const dObj = new Date(dispISO(date) + 'T12:00:00+08:00');
                            proposed.push({
                                date, type, slot,
                                brotherId: pick.brother.id,
                                brotherName: pick.brother.name,
                                score: pick.score,
                                why,
                                monthLabel: `${monthNames[month]} ${selectedYear}`,
                                dateLabel: dObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                            });
                        }
                    });
                });
            });

            // Roll back temp assignments — nothing is saved until Apply
            assignments = originalAssignments;
            gridShuffleKey = null;

            autoAssignPreview = proposed;
            autoAssignUnfilled = unfilled;
            autoAssignTbaLN = tbaLocalNeeds;
            renderAutoAssignPreview();
            document.getElementById('autoAssignModal').classList.remove('hidden');
            document.body.classList.add('modal-open');
        }

        function renderAutoAssignPreview() {
            const container = document.getElementById('autoAssignContent');
            const summary = document.getElementById('autoAssignSummary');
            const applyBtn = document.getElementById('autoAssignApplyBtn');
            if (!container) return;

            const proposed = autoAssignPreview || [];
            if (proposed.length === 0) {
                container.innerHTML = '<div class="text-center py-8"><p class="text-gray-500">No empty slots to fill (or no eligible brothers).</p></div>';
                if (summary) summary.textContent = 'No proposals.';
                if (applyBtn) applyBtn.disabled = true;
                return;
            }
            if (applyBtn) applyBtn.disabled = false;
            if (summary) summary.textContent = `${getAutoRange('grid').label}: ${proposed.length} proposed assignment(s)` + (autoAssignUnfilled ? ` • ${autoAssignUnfilled} slot(s) with no eligible brother` : '') + (autoAssignTbaLN ? ` • ${autoAssignTbaLN} Local Needs part(s) left as TBA for the elders` : '') + ' • past weeks are never filled; brothers are kept out of back-to-back meetings where possible. When brothers are equally due, the pick is random — press 🔀 Shuffle Again for a different draw.';

            // Group by month, then by date
            const byMonth = {};
            proposed.forEach((p, idx) => {
                if (!byMonth[p.monthLabel]) byMonth[p.monthLabel] = {};
                if (!byMonth[p.monthLabel][p.dateLabel]) byMonth[p.monthLabel][p.dateLabel] = [];
                byMonth[p.monthLabel][p.dateLabel].push({ ...p, idx });
            });

            let html = '';
            Object.keys(byMonth).forEach(monthLabel => {
                html += `<div class="mb-4"><div class="font-bold text-gray-900 mb-2">${monthLabel}</div>`;
                Object.keys(byMonth[monthLabel]).forEach(dateLabel => {
                    html += `<div class="mb-2"><div class="text-xs font-semibold text-gray-600 mb-1">${dateLabel}</div>`;
                    byMonth[monthLabel][dateLabel].forEach(p => {
                        html += `<div class="flex items-center justify-between gap-2 border border-gray-200 rounded-lg p-2 mb-1 text-sm">
                            <div class="flex-1 min-w-0">
                                <span class="text-gray-600">${typeLabel(p.type)}:</span>
                                <span class="font-semibold text-gray-900">${p.brotherName}</span>
                                <span class="text-xs text-gray-500">(${p.score}%)</span>${loadTags(brothers.find(b => b.id === p.brotherId))}${p.why ? ` <span class="stu-badge" title="Picked to give ministerial servants practice">🎓 ${escHtml(p.why)}</span>` : ''}
                            </div>
                            <button onclick="removeAutoAssignItem(${p.idx})" class="remove-part-btn" title="Remove">✕</button>
                        </div>`;
                    });
                    html += `</div>`;
                });
                html += `</div>`;
            });
            container.innerHTML = html;
        }

        function removeAutoAssignItem(idx) {
            if (!autoAssignPreview) return;
            autoAssignPreview = autoAssignPreview.filter((_, i) => i !== idx);
            renderAutoAssignPreview();
        }

        function applyAutoAssign() {
            const proposed = autoAssignPreview || [];
            if (proposed.length === 0) { closeAutoAssignModal(); return; }
            pushAssignmentUndoState();
            let applied = 0;
            proposed.forEach(p => {
                // Re-check the slot is still empty (safety) before assigning.
                // v62: sa Living as Christians, ang mismong slot ang tinitingnan — dati, natatapon ang ikalawang bahagi ng linggo
                const stillEmpty = p.type === 'Pamumuhay'
                    ? Number.isInteger(p.slot) && !pamAssignmentAt(p.date, p.slot) && !assignments.some(a => a.date === p.date && a.type === p.type && a.brotherId === p.brotherId)
                    : !assignments.some(a => a.date === p.date && a.type === p.type);
                if (stillEmpty) {
                    const na = { id: `assignment-${Date.now()}-${Math.random()}`, date: p.date, type: p.type, brotherId: p.brotherId };
                    if (p.type === 'Pamumuhay') na.slot = p.slot;
                    assignments.push(na);
                    applied++;
                }
            });
            saveData();
            autoAssignPreview = null;
            closeAutoAssignModal();
            render();
            alert(`Applied ${applied} assignment(s).` + (applied < proposed.length ? ` ${proposed.length - applied} skipped because the slot was already filled.` : '') + ` You can undo with ↩ Undo Last.`);
        }

        function closeAutoAssignModal() {
            document.getElementById('autoAssignModal').classList.add('hidden');
            document.body.classList.remove('modal-open');
        }

        function clearAssignmentsForSelectedMonth() {
            const monthStr = document.getElementById('monthSelect')?.value;
            if (!monthStr) {
                alert('Please select a month first.');
                return;
            }

            const [year, month] = monthStr.split('-').map(Number);
            const monthKey = `${year}-${String(month).padStart(2, '0')}`;

            if (!confirm(`Clear all assignments for ${monthStr}?`)) return;

            pushAssignmentUndoState();

            const assignmentsBefore = assignments.length;
            const sundayAssignmentsBefore = sundayAssignments.length;
            assignments = assignments.filter(a => !a.date.startsWith(monthKey));
            sundayAssignments = sundayAssignments.filter(a => !a.date.startsWith(monthKey));

            saveData();
            render();

            const removedCount = (assignmentsBefore - assignments.length) + (sundayAssignmentsBefore - sundayAssignments.length);
            alert(`Cleared ${removedCount} assignment(s) for ${monthStr}.`);
        }

        // Populate assignment type dropdown for grid view
        function populateGridTypeDropdown() {
            const select = document.getElementById('gridAssignmentType');
            if (!select) return;
            const currentValue = select.value;
            select.innerHTML = '';
            ASSIGNMENT_TYPES.forEach((type, idx) => {
                const option = document.createElement('option');
                option.value = type;
                option.textContent = typeLabel(type);
                select.appendChild(option);
            });
            if (currentValue && ASSIGNMENT_TYPES.includes(currentValue)) {
                select.value = currentValue;
            }
        }

        // Get all Thursdays for the visible month range (grouped by week-start month)
        function getThursdaysForYear() {
            // v24: naka-key sa 'YYYY-MM', puwedeng tumawid ng taon
            const allThursdays = {};
            gridMonthList().forEach(({ key, y, m }) => { allThursdays[key] = getThursdaysForMonthByWeekStart(y, m); });
            return allThursdays;
        }

        // Render Assignments Grid View
        function updateGridSearch() {
            gridSearchTerm = (document.getElementById('gridSearchInput')?.value || '').toLowerCase().trim();
            renderGrid();
        }

        function renderGrid() {
            const arEl = document.getElementById('autoRangeGrid');
            if (arEl) arEl.innerHTML = renderAutoRangeControls();
            const container = document.getElementById('gridContainer');
            if (!container) return;

            const selectedType = document.getElementById('gridAssignmentType')?.value || ASSIGNMENT_TYPES[0];
            const thursdaysByMonth = getThursdaysForYear();
            const gridMonthsList = gridMonthList(); // v24

            if (brothers.length === 0) {
                container.innerHTML = '<p class="text-gray-500 text-center py-8">No brothers yet. Import names in Brothers View first.</p>';
                return;
            }

            // Calculate max weeks per month for colspan
            let maxWeeks = {};
            for (const { key: m } of gridMonthsList) {
                maxWeeks[m] = thursdaysByMonth[m].length;
            }

            const legendEl = document.getElementById('gridLegend');
            if (legendEl) legendEl.innerHTML = renderGridLegend(selectedType);
            const thisThu = thursdayOfWeek(manilaTodayISO());
            const stuMap = studentTabPartsByName();
            let totalWeeks = 0;
            for (const { key: m } of gridMonthsList) totalWeeks += thursdaysByMonth[m].length;

            let html = renderNoMeetingBanner() + renderS38ConflictBanner() + renderMsTargetBanner() + renderSpacingBanner() + renderPublicTalkBanner() + renderAwayBanner('grid') + '<table class="grid-table grid-v14">';
            
            // Header row 1: Month names
            html += '<thead><tr><th class="name-cell" rowspan="2">Name</th>';
            for (const { key: m } of gridMonthsList) {
                if (maxWeeks[m] > 0) {
                    html += `<th class="month-header${m.endsWith('-01') ? ' year-start' : ''}" colspan="${maxWeeks[m]}">${gridMonthLabel(m)}</th>`;
                }
            }
            html += '<th class="total-head" rowspan="2" title="All parts in the months shown (incl. Students tab)">Total</th></tr>';

            // Header row 2: Week numbers (dates)
            html += '<tr>';
            const selectedTypeIndex = ASSIGNMENT_TYPES.indexOf(selectedType);
            for (const { key: m } of gridMonthsList) {
                thursdaysByMonth[m].forEach((dateStr, idx) => {
                    const day = parseInt(dispISO(dateStr).split('-')[2]); // v68: petsa ng pulong (hal. Martes)
                    // Check if this week has an assignment for the selected type
                    const hasAssignment = assignments.filter(a => a.date === dateStr && a.type === selectedType).length > 0;
                    const weekClass = (hasAssignment ? `week-type-${selectedTypeIndex}` : '') + (dateStr === thisThu ? ' now' : '') + (isNoMeetingWeek(dateStr) ? ' no-mtg' : '');
                    const headStyle = hasAssignment ? ` style="background:${gridTypeStyle(selectedType).head} !important"` : '';
                    html += `<th class="${weekClass}"${headStyle} title="${meetingDayName(dateStr)}, ${dispISO(dateStr)}${dateStr === thisThu ? ' (this week)' : ''}${hasAssignment ? ' ✓ ' + typeLabel(selectedType) + ' assigned' : ''}${isNoMeetingWeek(dateStr) ? ' — no meeting' : ''}">${day}</th>`;
                });
            }
            html += '</tr></thead>';

            // Collect all Thursdays in order for trail calculation and badge counts
            const allThursdaysList = [];
            for (const { key: m } of gridMonthsList) {
                thursdaysByMonth[m].forEach(d => allThursdaysList.push(d));
            }
            const visibleDatesSet = new Set(allThursdaysList);

            // Get current date for comparison
            const manilaStr = new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila' });
            const phTime = new Date(manilaStr);
            const todayStr = `${phTime.getFullYear()}-${String(phTime.getMonth() + 1).padStart(2, '0')}-${String(phTime.getDate()).padStart(2, '0')}`;

            // Body: one row per brother
            // v76: ang lumipat na ay nasa huling grupo, at lumalabas lang kung may nagampanan siya sa mga buwang nakikita
            const gridGroupOf = b => b.departed ? 'Moved' : getBrotherCategory(b);
            const sortedBrothers = [...brothers]
                .filter(b => !b.departed) // v77: nakatago na ang mga lumipat ng kongregasyon
                .sort((a, b) => {
                const aOrder = a.departed ? 99 : BROTHER_CATEGORIES.indexOf(getBrotherCategory(a));
                const bOrder = b.departed ? 99 : BROTHER_CATEGORIES.indexOf(getBrotherCategory(b));

                if (aOrder !== bOrder) return aOrder - bOrder;
                return a.name.localeCompare(b.name);
            });

            const filteredBrothers = gridSearchTerm
                ? sortedBrothers.filter(b => b.name.toLowerCase().includes(gridSearchTerm))
                : sortedBrothers;

            html += '<tbody>';
            const GROUP_LABEL = { Elder: 'ELDERS', MS: 'MINISTERIAL SERVANTS', Brother: 'BROTHERS — CBS Reader only', Moved: 'MOVED TO ANOTHER CONGREGATION — past parts only' };
            const BADGE = { Elder: ['E', 'gb-e'], MS: ['MS', 'gb-ms'], Brother: ['B', 'gb-b'] };
            let lastGroup = null;
            filteredBrothers.forEach((brother, rowIdx) => {
                const rowClass = getBrotherRowClass(brother, rowIdx);
                const cat = getBrotherCategory(brother);
                const grp = gridGroupOf(brother);
                if (grp !== lastGroup) {
                    lastGroup = grp;
                    const n = filteredBrothers.filter(b => gridGroupOf(b) === grp).length;
                    html += `<tr class="grid-group"><td class="name-cell">${GROUP_LABEL[grp] || escHtml(grp || 'OTHER')} <span class="gg-n">${n}</span></td><td colspan="${totalWeeks + 1}"></td></tr>`;
                }
                const [bLbl, bCls] = BADGE[cat] || ['?', 'gb-b'];
                // Lahat ng petsang may bahagi (grid + Students tab) — para sa pulang singsing at Total
                const myGrid = assignments.filter(a => a.brotherId === brother.id && !isNoMeetingWeek(a.date));
                const myStu = stuMap[normalizeBrotherName(brother.name)] || [];
                const partDates = new Set(myGrid.map(a => a.date).concat(myStu.map(s => s.date)));
                const isB2B = d => partDates.has(d) && ((() => { const p = adjacentMeeting(d, -1), n = adjacentMeeting(d, 1); return (p && partDates.has(p)) || (n && partDates.has(n)); })());
                const visibleTotal = myGrid.filter(a => visibleDatesSet.has(a.date)).length + myStu.filter(s => visibleDatesSet.has(s.date)).length;
                
                // Find the LAST assignment date for this brother FOR THE SELECTED TYPE ONLY
                const brotherTypeAssignments = assignments.filter(a => 
                    a.brotherId === brother.id && a.type === selectedType
                );
                let lastTypeAssignmentDate = null;
                if (brotherTypeAssignments.length > 0) {
                    lastTypeAssignmentDate = brotherTypeAssignments
                        .map(a => a.date)
                        .sort()
                        .reverse()[0]; // Get the most recent date for this type
                }

                const visibleTypeAssignmentsCount = assignments.filter(a => 
                    a.brotherId === brother.id &&
                    a.type === selectedType &&
                    visibleDatesSet.has(a.date)
                ).length;
                const countBadge = visibleTypeAssignmentsCount > 0 ? `<span class="ml-2 inline-flex items-center rounded-full bg-white/80 px-2 py-0.5 text-xs font-semibold text-gray-700">${visibleTypeAssignmentsCount}</span>` : '';
                const broOnlyRow = !categoryAllowsType(brother, selectedType);
                const readerRow = !broOnlyRow && selectedType === 'CBS Reader' && getBrotherCategory(brother) === 'Elder';
                const elderOnlyRow = broOnlyRow || readerRow || (requiresElder(null, selectedType) && getBrotherCategory(brother) !== 'Elder');
                const lockTag = broOnlyRow ? 'CBS Reader only' : readerRow ? 'MS & Brothers only' : 'elder only';
                const lockTitle = broOnlyRow ? 'Brothers (not Elder/MS): CBS Reader only' : readerRow ? 'CBS Reader goes to ministerial servants and brothers' : 'S-38: elder only for this assignment';
                html += `<tr class="${elderOnlyRow ? 'row-elder-only' : ''}"><td class="name-cell ${rowClass}" ${elderOnlyRow ? `title="${lockTitle}"` : ''}><span class="gbadge ${bCls}">${bLbl}</span>${brother.name}${brother.departed ? `<span class="elder-only-tag" title="Moved to another congregation">moved ${shortDate(brother.departed)}</span>` : ''}${awayBadge(brotherAwayRanges(brother))}${loadTags(brother)}${countBadge}${elderOnlyRow ? `<span class="elder-only-tag">${lockTag}</span>` : ''}</td>`;
                
                for (const { key: m } of gridMonthsList) {
                    thursdaysByMonth[m].forEach(dateStr => {
                        // v76: mula sa araw ng paglipat — hindi na mapipindot
                        if (isDepartedOn(brother, dateStr)) {
                            html += `<td class="week-cell no-mtg" style="cursor:not-allowed;opacity:.55" title="${escHtml(brother.name)} moved to another congregation on ${shortDate(brother.departed)}"></td>`;
                            return;
                        }
                        // Find ANY assignment for this brother on this date
                        const assignmentOnDate = assignments.find(a => 
                            a.date === dateStr && 
                            a.brotherId === brother.id
                        );
                        const allOnDate = assignments.filter(a => a.date === dateStr && a.brotherId === brother.id);
                        const stuOnDate = isNoMeetingWeek(dateStr) ? [] : myStu.filter(s => s.date === dateStr);
                        const ring = isB2B(dateStr) ? ' gchip-b2b' : '';
                        let chips = allOnDate.map(a => { const st = gridTypeStyle(a.type); const mr = !ring && monthRepeatOf(brother.id, a.date, a.type);
                                return gridChip(st.code, st.bg, st.fg, ring + (mr ? ' gchip-month' : ''), typeLabel(a.type) + (mr ? ` — ⚠ same part as his ${mr.date < a.date ? 'last' : 'next'} one (${shortDate(mr.date)})` : '')); }).join('') +
                            stuOnDate.map(s => gridChip(studentChipCode(s.label), GRID_STU_STYLE.bg, GRID_STU_STYLE.fg, 'gchip-stu' + ring, s.label + ' (Students tab)')).join('');
                        
                        let cellClass = '';
                        let trailInfo = '';
                        
                        // Check if brother has a Sunday assignment for this week
                        const hasSunday = hasSundayAssignment(brother.id, dateStr);
                        const sundayClass = hasSunday ? 'sunday-indicator' : '';
                        const sundayInfo = hasSunday ? ` - ☀️ Weekend: ${[...new Set(weekendEntriesInWeek(dateStr, brother.id).map(e => WEEKEND_ROLES[weekendRoleOf(e)].label))].join(', ')}` : '';
                        // v80: 🎤 kapag 10-min talk ang pinipili at may public talk siya sa Sabadong katabi
                        const ptCell = selectedType === '10 mins talk' && !isNoMeetingWeek(dateStr) ? publicTalkNear(brother.id, dateStr) : null;
                        const awCell = !isNoMeetingWeek(dateStr) ? brotherAwayOn(brother, dateStr) : null; // v81
                        
                        if (assignmentOnDate || stuOnDate.length) {
                            // v14: puting cell + chip na may code (hindi na buong kulay ang cell)
                            cellClass = assignmentOnDate ? `type-${ASSIGNMENT_TYPES.indexOf(assignmentOnDate.type)} has-part` : 'has-part';
                        } else {
                            // Show trailing color FROM January 1 TO the latest assignment for this type
                            // Trail extends to future dates (for advance assignments)
                            // This helps identify who has the least assignments for this type:
                            // - Long trail = assigned far into future = low priority
                            // - Short trail = last assignment was early = needs assignment soon
                            // - No trail (white) = never assigned this type = HIGH priority
                            
                            if (lastTypeAssignmentDate !== null && dateStr <= lastTypeAssignmentDate) {
                                // Show trail FROM start UP TO the last assignment date (including future)
                                cellClass = `trail-type-${selectedTypeIndex}`;
                                trailInfo = ` (${typeLabel(selectedType)} trail → last: ${lastTypeAssignmentDate})`;
                            }
                            // Dates AFTER last assignment or never assigned = no trail (white) - easy to identify
                        }
                        
                        const trailStyle = cellClass.startsWith('trail-type') ? ` style="background:${gridTypeStyle(selectedType).trail}"` : '';
                        const what = allOnDate.map(a => typeLabel(a.type)).concat(stuOnDate.map(s => s.label)).join(', ');
                        html += `<td class="week-cell ${cellClass} ${sundayClass}${dateStr === thisThu ? ' now' : ''}${isNoMeetingWeek(dateStr) ? ' no-mtg' : ''}${awCell ? ' away-cell' : ''}"${trailStyle} 
                            onclick="toggleGridAssignment('${dateStr}', '${selectedType}', '${brother.id}')" 
                            title="${brother.name} - ${dateStr}${what ? ' (' + what + ')' : trailInfo}${ring ? ' — ⚠ also has a part the meeting before/after' : ''}${sundayInfo}${ptCell ? ' — 🎤 ' + publicTalkText(ptCell) : ''}${awCell ? ' — 🚫 ' + escHtml(awayText(awCell)) : ''}">${chips}${ptCell ? '<span class="pt-mic">🎤</span>' : ''}</td>`;
                    });
                }
                html += `<td class="total-cell">${visibleTotal || ''}</td></tr>`;
            });
            html += '</tbody></table>';

            container.innerHTML = html;
        }

        // Toggle assignment from grid cell click
        function toggleGridAssignment(date, type, brotherId) {
            const _b = brothers.find(x => x.id === brotherId);
            if (isDepartedOn(_b, date)) { alert(`${_b.name} moved to another congregation on ${shortDate(_b.departed)}. Pick another brother for this week.`); return; }
            pushAssignmentUndoState();
            const existingIndex = assignments.findIndex(a => 
                a.date === date && a.type === type && a.brotherId === brotherId
            );

            if (existingIndex >= 0) {
                // Remove assignment
                assignments.splice(existingIndex, 1);
            } else {
                // S-38: kumpirmahin kapag hindi elder sa Chairman/CBS
                if (!checkBrotherRule(brotherId, type)) return;
                if (!confirmElderOnly(brotherId, type, date)) return;
                if (!confirmRoleRule(brotherId, type, date)) return;
                if (!confirmSpecialWeek(date, type)) return;
                if (!confirmSpacing(brotherId, date, type)) return;
                if (!confirmPublicTalk(brotherId, type, date)) return; // v80
                if (!confirmAway(brotherId, date)) return; // v81

                // Check monthly limit
                const [year, month] = date.split('-');
                const monthKey = `${year}-${month}`;
                const monthCount = assignments.filter(a => a.brotherId === brotherId && a.date.startsWith(monthKey)).length;

                if (monthCount >= 3) {
                    alert('Cannot assign - this brother already has 3 assignments this month.');
                    return;
                }

                // For non-Pamumuhay types, remove existing assignment for that slot first
                if (type !== 'Pamumuhay') {
                    const existingSlot = assignments.findIndex(a => a.date === date && a.type === type);
                    if (existingSlot >= 0) {
                        assignments.splice(existingSlot, 1);
                    }
                }

                // Add new assignment
                const na = { id: `assignment-${Date.now()}-${Math.random()}`, date, type, brotherId };
                if (type === 'Pamumuhay') na.slot = nextPamumuhaySlot(date); // v62
                assignments.push(na);
            }

            saveData();
            renderGrid();
        }


        function handleSundaySelect(event, thursday) {
            const brotherId = event.target.value;
            if (brotherId) {
                toggleSundayAssignment(brotherId, thursday);
                event.target.value = '';
            }
        }


        // Show brother details modal


        // Export data to JSON file
        // ==================== BACKUP FOLDER SAVE (File System Access API) ====================
        // Persists a chosen directory handle in IndexedDB so exports go straight to the
        // user's backups folder after a one-time pick. Falls back to a normal download
        // when the API is unavailable (file://, Firefox, Safari) or the user cancels.
        function idbOpen() {
            return new Promise((resolve, reject) => {
                const req = indexedDB.open('nc_fs', 1);
                req.onupgradeneeded = () => { req.result.createObjectStore('handles'); };
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error);
            });
        }
        async function idbGetHandle(key = 'backupDir') {
            try {
                const db = await idbOpen();
                return await new Promise((resolve) => {
                    const tx = db.transaction('handles', 'readonly');
                    const r = tx.objectStore('handles').get(key);
                    r.onsuccess = () => resolve(r.result || null);
                    r.onerror = () => resolve(null);
                });
            } catch (e) { return null; }
        }
        async function idbSetHandle(handle, key = 'backupDir') {
            try {
                const db = await idbOpen();
                const tx = db.transaction('handles', 'readwrite');
                if (handle) tx.objectStore('handles').put(handle, key); else tx.objectStore('handles').delete(key);
            } catch (e) { /* ignore */ }
        }

        function downloadBlobFallback(filename, blob) {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }

        // v27: pangkalahatang pag-save sa isang folder na pinili minsan (naaalala sa IndexedDB sa ilalim ng `key`)
        let lastSaveFolderName = '';
        // ==================== v71: pahintulot sa folder — hinihingi AGAD pagkapindot ====================
        // Ang browser ay pumapayag lang magtanong ("Allow editing?") o magbukas ng folder picker sa loob ng ilang segundo
        // matapos pumindot. Dati, ginagawa muna ang slip/Excel/PDF (ilang segundo) bago humingi → tahimik na tinatanggihan
        // ng browser, lalo na pagkatapos i-restart ang browser (nawawala ang dating pahintulot). Ngayon: hingi muna, saka gawa.
        const SAVE_DIRS = {
            backup:   { key: 'backupDir',   pickerId: 'ncBackups',  startIn: null,        label: 'backups' },
            schedule: { key: 'scheduleDir', pickerId: 'ncSchedule', startIn: 'backupDir', label: 'schedule' }
        };
        const _dirPrep = {};
        function withTimeout(p, ms, fallback) { return Promise.race([p, new Promise(r => setTimeout(() => r(fallback), ms))]); }
        async function ensureDirAccess(key, pickerId, startInKey) {
            if (!window.showDirectoryPicker) { _dirPrep[key] = { dir: null, t: Date.now() }; return null; }
            let dir = await withTimeout(idbGetHandle(key), 4000, null);
            let result = null;
            try {
                if (dir) {
                    let perm = await dir.queryPermission({ mode: 'readwrite' });
                    if (perm !== 'granted') {
                        const tip = appToast(`Your browser is asking to let the app save to the "${dir.name}" folder.\nClick "Allow" (or "Allow on every visit") near the address bar.`, 'info', 0);
                        try { perm = await dir.requestPermission({ mode: 'readwrite' }); } finally { tip.remove(); }
                    }
                    if (perm === 'granted') result = dir;
                    else appToast(`The browser did not allow saving to "${dir.name}". Choose the folder in the window that opens (or click the button again and choose Allow).`, 'warn', 12000);
                }
                if (!result) {
                    const opts = { id: pickerId, mode: 'readwrite' };
                    const near = startInKey ? await withTimeout(idbGetHandle(startInKey), 4000, null) : null;
                    if (near) opts.startIn = near;
                    result = await window.showDirectoryPicker(opts);
                    await idbSetHandle(result, key);
                }
            } catch (e) {
                result = null;
                if (e && e.name === 'AbortError') appToast('No folder chosen — the file(s) will go to your Downloads folder instead.', 'warn', 10000);
                else appToast(`⚠ Could not open the save folder (${e && e.name ? e.name + ': ' : ''}${e && e.message ? e.message : e}).\nThe file(s) will go to your Downloads folder. Click the button again to retry.`, 'err', 0);
            }
            _dirPrep[key] = { dir: result, t: Date.now() };
            return result;
        }
        // tawagin sa UNANG linya ng bawat export button (habang sariwa pa ang pagpindot)
        function prepSaveFolder(which) { const d = SAVE_DIRS[which]; return ensureDirAccess(d.key, d.pickerId, d.startIn); }
        // gamitin ang inihandang folder (kung kanina lang), kung hindi ay humingi ngayon
        async function getSaveDir(key, pickerId, startInKey) {
            const p = _dirPrep[key];
            if (p && Date.now() - p.t < 10 * 60000) return p.dir;
            return ensureDirAccess(key, pickerId, startInKey);
        }
        function toastDownloaded(n) { appToast(`⬇ ${n} file(s) went to your Downloads folder.`, 'info', 10000); }

        async function saveToDir(key, pickerId, filename, blob, startInKey, subfolder) {
            lastSaveFolderName = '';
            // Fallback path when the API is not available (e.g. file://, unsupported browser)
            if (!window.showDirectoryPicker) {
                downloadBlobFallback(filename, blob);
                return 'download';
            }
            try {
                let dir = await getSaveDir(key, pickerId, startInKey); // v71
                if (!dir) { downloadBlobFallback(filename, blob); toastDownloaded(1); return 'download'; }
                // v31: isang subfolder sa loob ng piniling folder (hal. "backups") — ginagawa kung wala pa.
                // Kung ang mismong piniling folder ay may ganoong pangalan na, doon na mismo (hindi backups\backups).
                if (subfolder && String(dir.name || '').toLowerCase() !== subfolder.toLowerCase()) {
                    dir = await dir.getDirectoryHandle(subfolder, { create: true });
                }
                const fileHandle = await dir.getFileHandle(filename, { create: true });
                const writable = await fileHandle.createWritable();
                await writable.write(blob);
                await writable.close();
                lastSaveFolderName = dir.name || '';
                return 'folder';
            } catch (e) {
                // v71: ipakita ang dahilan (dati, tahimik lang)
                delete _dirPrep[key];
                appToast(`⚠ Could not save to the folder (${e && e.name ? e.name + ': ' : ''}${e && e.message ? e.message : e}). Downloading instead.`, 'err', 0);
                downloadBlobFallback(filename, blob);
                toastDownloaded(1);
                return 'download';
            }
        }
        async function saveToBackups(filename, blob) {
            return saveToDir('backupDir', 'ncBackups', filename, blob);
        }
        // v31/v32: ang JSON backup at Excel export ay sa "backups" subfolder (hal. new-cong-files\backups), hindi na nakakalat sa labas
        const BACKUP_SUBFOLDER = 'backups';
        async function saveBackupJson(filename, blob) {
            return saveToDir('backupDir', 'ncBackups', filename, blob, null, BACKUP_SUBFOLDER);
        }
        // v27: S-140 PDF → folder na "schedule" (pipiliin minsan; nagsisimula malapit sa backups folder)
        async function saveToSchedule(filename, blob) {
            return saveToDir('scheduleDir', 'ncSchedule', filename, blob, 'backupDir');
        }
        async function changeScheduleFolder() {
            await idbSetHandle(null, 'scheduleDir');
            alert('Next time you export the S-140 or S-89 slips, the app will ask you to pick the folder again.\n\nPick: Coding\\new-cong-files\\schedule');
        }

        // v37: i-save ang maraming file sa isang subfolder sa loob ng "schedule" folder (hal. "S-89 Slips").
        // Minsan lang hihingiin ang folder; gagawin ang subfolder kung wala pa. files = [{name, blob}].
        async function saveManyToScheduleSub(subfolder, files) {
            return saveManyToSchedulePath(subfolder ? [subfolder] : [], files);
        }
        // v55: folder kada buwan — "2026-11 November" (YYYY-MM sa unahan para maayos ang pagkakasunod sa Explorer)
        const MONTH_NAMES_EN = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        function monthFolderName(year, month) { return `${year}-${String(month).padStart(2, '0')} ${MONTH_NAMES_EN[month]}`; }
        // v55: i-save sa isang path ng mga subfolder sa loob ng schedule folder (hal. ["2026-11 November", "S-89 Slips"]); ginagawa kung wala pa
        async function saveManyToSchedulePath(pathParts, files, removePrefixes) {
            lastSaveFolderName = '';
            if (!window.showDirectoryPicker) {
                files.forEach(f => downloadBlobFallback(f.name, f.blob));
                return { where: 'download', folder: '', saved: files.length };
            }
            try {
                const dir = await getSaveDir('scheduleDir', 'ncSchedule', 'backupDir'); // v71
                if (!dir) {
                    files.forEach(f => downloadBlobFallback(f.name, f.blob));
                    return { where: 'download', folder: '', saved: files.length };
                }
                let sub = dir;
                const made = [];
                for (const part of (pathParts || []).filter(Boolean)) {
                    if (String(sub.name || '').toLowerCase() === part.toLowerCase()) continue; // napili na mismo ang folder na ito
                    sub = await sub.getDirectoryHandle(part, { create: true });
                    made.push(part);
                }
                // v69: alisin muna ang lumang file ng parehong bahagi (hal. "S-89 2026-12-08 #4 " na iba na ang pangalan)
                let removed = 0;
                if (removePrefixes && removePrefixes.length && sub.entries && sub.removeEntry) {
                    const keep = new Set(files.map(f => f.name));
                    const old = [];
                    for await (const [name, h] of sub.entries()) {
                        if (h.kind === 'file' && !keep.has(name) && removePrefixes.some(p => name.startsWith(p))) old.push(name);
                    }
                    for (const name of old) { try { await sub.removeEntry(name); removed++; } catch (e) { /* naka-lock o bawal — hayaan */ } }
                }
                let saved = 0;
                for (const f of files) {
                    const fh = await sub.getFileHandle(f.name, { create: true });
                    const w = await fh.createWritable();
                    await w.write(f.blob);
                    await w.close();
                    saved++;
                }
                lastSaveFolderName = sub.name || '';
                return { where: 'folder', folder: [dir.name || 'schedule', ...made].join('\\'), saved, removed };
            } catch (e) {
                delete _dirPrep.scheduleDir;
                files.forEach(f => downloadBlobFallback(f.name, f.blob));
                return { where: 'download', folder: '', saved: files.length, error: (e && e.name ? e.name + ': ' : '') + (e && e.message ? e.message : e) };
            }
        }

        async function exportData() {
            await prepSaveFolder('backup'); // v71: hingi muna ng pahintulot habang sariwa ang pagpindot
            const data = {
                exportDate: new Date().toISOString(),
                version: '1.1',
                brothers: brothers,
                assignments: assignments,
                sundayAssignments: sundayAssignments,
                brotherEligibility: brotherEligibility,
                people: people,
                meetingEditorData: meetingEditorData,
                studentSettings: studentSettings,
                meetingSettings: meetingSettings,
                nameAliases: nameAliases // v64: mga pangalang itinugma sa PDF import
            };
            const jsonStr = JSON.stringify(data, null, 2);
            const blob = new Blob([jsonStr], { type: 'application/json' });
            const dateStr = new Date().toISOString().slice(0, 10);
            const where = await saveBackupJson(`new-cong-tracker-backup-${dateStr}.json`, blob);
            localStorage.setItem('nc_lastBackup', new Date().toISOString());
            const _br = document.getElementById('backupReminder'); if (_br) _br.classList.add('hidden');
            alert(where === 'folder' ? `Backup saved to the "${lastSaveFolderName || BACKUP_SUBFOLDER}" folder!\n(new-cong-tracker-backup-${dateStr}.json)` : 'Data exported successfully! The file has been downloaded.');
        }

        // Export to Excel with colored grids and separate sheets per category

        // ==================== v42: Students Grid LANG (color-coded bawat bahagi + legend) ====================
        // Isang sheet: bawat tao × linggo. Ang code sa cell = uri ng bahagi (BR/SC/FL/MD/EB/T);
        // (code) naka-italic + maputlang kulay = partner/assistant. May Role column (Elder/MS/Pub) at legend sa itaas.
        const XL_GOLD = 'BE8900', XL_GOLD_DARK = '92400E', XL_GOLD_PALE = 'FEF3C7', XL_NAVY = '1E3A5F';
        const STU_GRID_CODE = {
            bible:       { code: 'BR', label: 'Bible Reading',             bg: 'DBEAFE', fg: '1E3A8A' },
            initial:     { code: 'SC', label: 'Starting a Conversation',   bg: 'DCFCE7', fg: '166534' },
            returnVisit: { code: 'FL', label: 'Following Up',              bg: 'CCFBF1', fg: '115E59' },
            study:       { code: 'MD', label: 'Making Disciples',          bg: 'EDE9FE', fg: '5B21B6' },
            explainDemo: { code: 'EB', label: 'Explaining Beliefs',        bg: 'FFEDD5', fg: '9A3412' },
            explainTalk: { code: 'EB', label: 'Explaining Beliefs',        bg: 'FFEDD5', fg: '9A3412' },
            talk:        { code: 'T',  label: 'Talk',                      bg: 'FFE4E6', fg: '9F1239' },
            unknown:     { code: '?',  label: 'Unrecognized part',         bg: 'F3F4F6', fg: '6B7280' }
        };
        const STU_GRID_LEGEND = [
            STU_GRID_CODE.bible, STU_GRID_CODE.initial, STU_GRID_CODE.returnVisit,
            STU_GRID_CODE.study, STU_GRID_CODE.explainDemo, STU_GRID_CODE.talk
        ];
        function xlCell(v, o = {}) {
            const isNum = typeof v === 'number';
            const c = { v: v ?? '', t: isNum ? 'n' : 's', s: {
                font: { color: { rgb: o.fg || '111827' }, bold: !!o.b, italic: !!o.i, sz: o.sz || 11 },
                alignment: { horizontal: o.al || 'left', vertical: 'center', wrapText: !!o.wrap },
                border: { top: { style: 'thin', color: { rgb: 'D1D5DB' } }, bottom: { style: 'thin', color: { rgb: 'D1D5DB' } },
                          left: { style: 'thin', color: { rgb: 'D1D5DB' } }, right: { style: 'thin', color: { rgb: 'D1D5DB' } } } } };
            if (o.bg) c.s.fill = { fgColor: { rgb: o.bg } };
            return c;
        }
        function xlDate(d) { return new Date(dispISO(d) + 'T12:00:00+08:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
        function xlPale(hex) {
            const n = parseInt(hex, 16); let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
            r = Math.round(r + (255 - r) * 0.55); g = Math.round(g + (255 - g) * 0.55); b = Math.round(b + (255 - b) * 0.55);
            return ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0').toUpperCase();
        }
        function roleAbbr(atas) { return atas === 'Elder' ? 'Elder' : atas === 'MS' ? 'MS' : atas === 'Publisher' ? 'Pub' : atas === 'UB-Publisher' ? 'Pub' : atas === 'Bible Student' ? 'Study' : ''; }
        function studentExcelWeeks() {
            return Object.keys(meetingEditorData).map(k => (k.match(/^week_(\d{4}-\d{2}-\d{2})$/) || [])[1]).filter(Boolean).sort()
                .filter(d => { const md = meetingEditorData[getMeetingEditorKey(d)] || {};
                    return isNoMeetingWeek(d) || md.bibleReadingName || md.bibleReading || (md.ministryParts || []).length; });
        }
        function buildStudentExcelSheets() {
            const res = { sheets: [], hasData: false, partCount: 0, personCount: 0 };
            if (typeof XLSX === 'undefined') return res;
            const weeks = studentExcelWeeks();
            const today = manilaTodayISO(), nowThu = thursdayOfWeek(today);
            const anyName = md => !!((md.bibleReadingName || '').trim() || (md.ministryParts || []).some(p => (p.name || '').trim() || (p.assistant || '').trim()));

            const hist = buildStudentHistory();
            const meetWeeks = weeks.filter(d => !isNoMeetingWeek(d) && (d >= nowThu || anyName(meetingEditorData[getMeetingEditorKey(d)] || {})));
            const inRotation = p => p.active !== false && p.gender && (p.atas !== 'Elder' || studentSettings.includeElders);
            const pool = people.filter(p => inRotation(p) || (hist[p.id] || []).length);
            const sortP = (a, b) => (a.gender === b.gender ? 0 : a.gender === 'Brother' ? -1 : 1) || personLabel(a).localeCompare(personLabel(b));
            pool.sort(sortP);
            res.personCount = pool.length;

            const nCols = 3 + meetWeeks.length + 2;              // Name, B/S, Role, weeks, Student, Assistant
            const last = nCols - 1;
            const g = [], merges = [];
            const mergeFull = r => merges.push({ s: { r, c: 0 }, e: { r, c: last } });
            const mergeFrom = (r, c) => merges.push({ s: { r, c }, e: { r, c: last } });

            // --- Title ---
            const congName = (meetingSettings.congName || '').trim() || 'Students Grid';
            g.push([xlCell(`Students Grid \u2014 ${congName}`, { bg: XL_GOLD, fg: 'FFFFFF', b: 1, sz: 13 })]); mergeFull(g.length - 1);
            // --- Legend ---
            g.push([xlCell("LEGEND \u2014 cell shows the person's part that week. (AST) = served as PARTNER/assistant.", { bg: XL_GOLD_PALE, fg: XL_GOLD_DARK, b: 1 })]); mergeFull(g.length - 1);
            for (let i = 0; i < STU_GRID_LEGEND.length; i += 3) {
                const row = []; let c = 0;
                STU_GRID_LEGEND.slice(i, i + 3).forEach(k => {
                    row.push(xlCell(k.code, { bg: k.bg, fg: k.fg, b: 1, al: 'center' }));
                    row.push(xlCell(k.label, {})); row.push(xlCell('', {})); row.push(xlCell('', {}));
                    merges.push({ s: { r: g.length, c: c + 1 }, e: { r: g.length, c: c + 3 } });
                    c += 4;
                });
                g.push(row);
            }
            g.push([xlCell('(AST)', { bg: 'E5E7EB', fg: '374151', i: 1, al: 'center' }), xlCell('= served as partner / assistant that week (part type not shown)', {})]); mergeFrom(g.length - 1, 1);
            g.push([xlCell('Role', { bg: 'E5E7EB', fg: '374151', b: 1, al: 'center' }), xlCell('Elder / MS / Pub \u2014 congregation role in its own column (Elder & MS tinted)', {})]); mergeFrom(g.length - 1, 1);
            g.push([xlCell('', {})]);                            // blangkong hanay

            // --- Header (month + day) ---
            const monthRow = [xlCell('Name', { bg: XL_NAVY, fg: 'FFFFFF', b: 1 }), xlCell('', { bg: XL_NAVY }), xlCell('', { bg: XL_NAVY })];
            const dayRow = [xlCell('', { bg: XL_NAVY }), xlCell('B/S', { bg: XL_NAVY, fg: 'FFFFFF', b: 1, al: 'center' }), xlCell('Role', { bg: XL_NAVY, fg: 'FFFFFF', b: 1, al: 'center' })];
            let pm = '';
            meetWeeks.forEach(d => {
                const ym = d.slice(0, 7);
                monthRow.push(xlCell(ym !== pm ? new Date(d + 'T12:00:00+08:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : '', { bg: '2563EB', fg: 'FFFFFF', b: 1, al: 'center' }));
                pm = ym;
                dayRow.push(xlCell(String(+dispISO(d).slice(8)), { bg: d === nowThu ? '2563EB' : XL_NAVY, fg: 'FFFFFF', b: 1, al: 'center' }));
            });
            monthRow.push(xlCell('Student', { bg: XL_GOLD_DARK, fg: 'FFFFFF', b: 1, al: 'center' }), xlCell('Assistant', { bg: XL_GOLD_DARK, fg: 'FFFFFF', b: 1, al: 'center' }));
            dayRow.push(xlCell('', { bg: XL_GOLD_DARK }), xlCell('', { bg: XL_GOLD_DARK }));
            const headTop = g.length;
            g.push(monthRow, dayRow);

            // --- Isa-isang tao ---
            let prevG = null, zebra = 0;
            pool.forEach(p => {
                if (p.gender !== prevG) {
                    prevG = p.gender; zebra = 0;
                    g.push([xlCell(p.gender === 'Brother' ? 'BROTHERS' : p.gender === 'Sister' ? 'SISTERS' : 'NO BROTHER/SISTER SET', { bg: 'E5E7EB', fg: '374151', b: 1 })]);
                    mergeFull(g.length - 1);
                }
                const bg = zebra++ % 2 ? 'F9FAFB' : 'FFFFFF';
                const ev = hist[p.id] || [];
                const roleBg = p.atas === 'Elder' ? 'DBEAFE' : p.atas === 'MS' ? 'CCFBF1' : bg;
                const row = [xlCell(personLabel(p) + (p.pioneer ? ' (RP)' : ''), { bg, b: 1 }),
                             xlCell(p.gender === 'Brother' ? 'B' : p.gender === 'Sister' ? 'S' : '', { bg, al: 'center' }),
                             xlCell(roleAbbr(p.atas), { bg: roleBg, fg: '111827', b: p.atas === 'Elder' || p.atas === 'MS', al: 'center' })];
                let sc = 0, as = 0;
                meetWeeks.forEach(d => {
                    const e = ev.filter(x => x.date === d);
                    if (!e.length) { row.push(xlCell('', { bg })); return; }
                    const parts = e.map(x => {
                        const K = STU_GRID_CODE[x.kind] || STU_GRID_CODE.unknown;
                        // v43: partner/assistant = neutral (AST), hindi na ipinapakita kung anong part
                        if (x.role === 'Assistant') { as++; return { txt: '(AST)', bg: 'E5E7EB', fg: '374151', i: 1 }; }
                        sc++; return { txt: K.code, bg: K.bg, fg: K.fg, i: 0 };
                    });
                    const main = parts[0];
                    row.push(xlCell(parts.map(x => x.txt).join('/'), { bg: main.bg, fg: main.fg, b: !main.i, i: !!main.i, al: 'center' }));
                });
                row.push(xlCell(sc || '', { bg: 'FFF7ED', fg: XL_GOLD_DARK, b: 1, al: 'center' }),
                         xlCell(as || '', { bg: 'FFF7ED', fg: XL_GOLD_DARK, al: 'center' }));
                g.push(row);
                if (sc) res.partCount++;
            });

            const ws = XLSX.utils.aoa_to_sheet(g);
            ws['!cols'] = [{ wch: 28 }, { wch: 5 }, { wch: 7 }, ...meetWeeks.map(() => ({ wch: 6 })), { wch: 9 }, { wch: 10 }];
            ws['!merges'] = merges;
            ws['!views'] = [{ state: 'frozen', xSplit: 3, ySplit: headTop + 2 }];

            res.hasData = people.length > 0 || res.partCount > 0;
            if (res.hasData) res.sheets = [{ name: 'Students Grid', ws }];
            return res;
        }

        async function exportToExcel() {
            if (typeof XLSX === 'undefined') {
                alert('Excel library not loaded. Please check your internet connection and refresh the page.');
                return;
            }
            await prepSaveFolder('backup'); // v71

            // Color mapping for each assignment type (Excel hex colors without #)
            // v14: kapareho ng kulay sa Assignments tab
            const typeColors = {};
            ASSIGNMENT_TYPES.forEach(t => { const st = gridTypeStyle(t); typeColors[t] = { bg: st.bg.slice(1), header: st.head.slice(1), fg: st.fg.slice(1) }; });

            // Get all weeks from assignments (sorted)
            const allWeeks = [...new Set(assignments.map(a => a.date))].sort();
            loadMeetingEditorData();
            const stuSheets = buildStudentExcelSheets();   // v33: mga estudyante (Students tab)
            if (allWeeks.length === 0 && !stuSheets.hasData) {
                alert('No assignments to export yet.');
                return;
            }

            // Group weeks by month for column headers
            const weeksByMonth = {};
            allWeeks.forEach(week => {
                const [year, month] = week.split('-');
                const monthKey = `${year}-${month}`;
                if (!weeksByMonth[monthKey]) weeksByMonth[monthKey] = [];
                weeksByMonth[monthKey].push(week);
            });

            // Create workbook
            const wb = XLSX.utils.book_new();

            // Helper: create cell with style
            function styledCell(value, bgColor, fontColor = '000000', bold = false) {
                return {
                    v: value,
                    t: 's',
                    s: {
                        fill: { fgColor: { rgb: bgColor } },
                        font: { color: { rgb: fontColor }, bold: bold },
                        alignment: { horizontal: 'center', vertical: 'center' },
                        border: {
                            top: { style: 'thin', color: { rgb: 'D1D5DB' } },
                            bottom: { style: 'thin', color: { rgb: 'D1D5DB' } },
                            left: { style: 'thin', color: { rgb: 'D1D5DB' } },
                            right: { style: 'thin', color: { rgb: 'D1D5DB' } }
                        }
                    }
                };
            }

            // Create sheet for each assignment type
            ASSIGNMENT_TYPES.forEach(type => {
                const typeAssignments = assignments.filter(a => a.type === type);
                const colors = typeColors[type] || { bg: 'F3F4F6', header: '374151' };
                
                // Lighter trail colors per type (for cells before the last assignment)
                const trailColors = {};
                ASSIGNMENT_TYPES.forEach(t => { trailColors[t] = gridTypeStyle(t).trail.slice(1); });
                const trailBg = trailColors[type] || 'F9FAFB';


                let sheetBrothers = brothers.filter(b => !b.departed).filter(b => isSelectableForAssignment(b) && brotherEligibility[b.id]?.[type] !== false &&
                    ((!(requiresElder(null, type) && getBrotherCategory(b) !== 'Elder') && categoryAllowsType(b, type) && !(type === 'CBS Reader' && getBrotherCategory(b) === 'Elder')) || typeAssignments.some(a => a.brotherId === b.id)));

                // Build data array
                const data = [];
                
                // Header row 1: Assignment Type Title
                data.push([styledCell(typeLabel(type), colors.header, 'FFFFFF', true)]);
                
                // Header row 2: Month headers spanning multiple columns
                const monthRow = [styledCell('Brother', '1E3A5F', 'FFFFFF', true), styledCell('Role', '1E3A5F', 'FFFFFF', true)];
                Object.keys(weeksByMonth).sort().forEach(monthKey => {
                    const [year, month] = monthKey.split('-');
                    const monthName = new Date(year, parseInt(month) - 1).toLocaleString('en-US', { month: 'short', year: 'numeric' });
                    const weeks = weeksByMonth[monthKey];
                    // Add month name for first week, empty for rest
                    weeks.forEach((_, i) => {
                        monthRow.push(styledCell(i === 0 ? monthName : '', '2563EB', 'FFFFFF', true));
                    });
                });
                data.push(monthRow);
                
                // Header row 3: Week dates
                const weekRow = [styledCell('', '1E3A5F', 'FFFFFF', true), styledCell('', '1E3A5F', 'FFFFFF', true)];
                allWeeks.forEach(week => {
                    const [, , day] = week.split('-');
                    weekRow.push(styledCell(day, '1E3A5F', 'FFFFFF', true));
                });
                data.push(weekRow);
                
                // Data rows: one per brother
                const sortedBrothers = [...sheetBrothers].sort((a, b) => brotherPrivRank(a) - brotherPrivRank(b) || a.name.localeCompare(b.name));
                sortedBrothers.forEach((brother, idx) => {
                    const row = [];
                    const rowBg = idx % 2 === 0 ? 'FFFFFF' : 'F9FAFB';
                    
                    // Brother name
                    row.push(styledCell(brother.name, rowBg, '111827', true));
                    // v42: Role (Elder / MS / Bro) — tinted for Elder & MS
                    const cat = getBrotherCategory(brother);
                    row.push(styledCell(cat === 'Elder' ? 'Elder' : cat === 'MS' ? 'MS' : 'Pub', cat === 'Elder' ? 'DBEAFE' : cat === 'MS' ? 'CCFBF1' : rowBg, '111827', cat !== 'Brother'));
                    
                    // Find last assignment date for this brother & type (for trail)
                    const brotherTypeAssignments = typeAssignments.filter(a => a.brotherId === brother.id);
                    let lastAssignmentDate = null;
                    if (brotherTypeAssignments.length > 0) {
                        lastAssignmentDate = brotherTypeAssignments.map(a => a.date).sort().reverse()[0];
                    }

                    // Check each week
                    allWeeks.forEach(week => {
                        const hasAssignment = brotherTypeAssignments.some(a => a.date === week);
                        
                        if (hasAssignment) {
                            row.push(styledCell(gridTypeStyle(type).code, colors.bg, colors.fg || '000000', true));
                        } else if (lastAssignmentDate && week <= lastAssignmentDate) {
                            // Trail: lighter color for weeks before the last assignment
                            row.push(styledCell('', trailBg, '000000', false));
                        } else {
                            row.push(styledCell('', rowBg, '000000', false));
                        }
                    });
                    
                    data.push(row);
                });
                
                // Create worksheet
                const ws = XLSX.utils.aoa_to_sheet(data);
                
                // Set column widths
                const colWidths = [{ wch: 25 }, { wch: 7 }]; // Brother + Role
                allWeeks.forEach(() => colWidths.push({ wch: 5 })); // Week columns
                ws['!cols'] = colWidths;
                
                // Add sheet to workbook (sheet name limited to 31 chars)
                const sheetName = typeLabel(type).substring(0, 31);
                XLSX.utils.book_append_sheet(wb, ws, sheetName);
            });

            // Create Summary sheet
            const summaryData = [];
            summaryData.push([styledCell('Assignment Summary', '1E3A5F', 'FFFFFF', true)]);
            summaryData.push([styledCell('', 'FFFFFF')]);
            
            // Header
            const summaryHeader = [styledCell('Brother', '374151', 'FFFFFF', true), styledCell('Role', '374151', 'FFFFFF', true)];
            ASSIGNMENT_TYPES.forEach(type => {
                const colors = typeColors[type] || { bg: 'F3F4F6', header: '374151' };
                summaryHeader.push(styledCell(typeLabel(type), colors.header, 'FFFFFF', true));
            });
            summaryHeader.push(styledCell('Total', '1E3A5F', 'FFFFFF', true));
            summaryData.push(summaryHeader);
            
            // Brother rows
            const sortedBrothers = brothers.filter(b => !b.departed).sort((a, b) => brotherPrivRank(a) - brotherPrivRank(b) || a.name.localeCompare(b.name));
            sortedBrothers.forEach((brother, idx) => {
                const row = [];
                const rowBg = idx % 2 === 0 ? 'FFFFFF' : 'F9FAFB';
                row.push(styledCell(brother.name, rowBg, '111827', true));
                // v42: Role (Elder / MS / Bro) — tinted for Elder & MS
                const cat = getBrotherCategory(brother);
                row.push(styledCell(cat === 'Elder' ? 'Elder' : cat === 'MS' ? 'MS' : 'Pub', cat === 'Elder' ? 'DBEAFE' : cat === 'MS' ? 'CCFBF1' : rowBg, '111827', cat !== 'Brother'));
                
                let total = 0;
                ASSIGNMENT_TYPES.forEach(type => {
                    const colors = typeColors[type] || { bg: 'F3F4F6', header: '374151' };
                    const count = assignments.filter(a => 
                        a.brotherId === brother.id && a.type === type
                    ).length;
                    total += count;
                    row.push(styledCell(count > 0 ? count.toString() : '', count > 0 ? colors.bg : rowBg, '000000', count > 0));
                });
                row.push(styledCell(total.toString(), 'E0E7FF', '1E3A5F', true));
                
                summaryData.push(row);
            });
            
            const summaryWs = XLSX.utils.aoa_to_sheet(summaryData);
            const summaryColWidths = [{ wch: 25 }, { wch: 7 }];
            ASSIGNMENT_TYPES.forEach(() => summaryColWidths.push({ wch: 12 }));
            summaryColWidths.push({ wch: 8 });
            summaryWs['!cols'] = summaryColWidths;
            
            // Insert Summary as first sheet
            XLSX.utils.book_append_sheet(wb, summaryWs, 'Summary');
            
            // Reorder sheets to put Summary first
            stuSheets.sheets.forEach(s => XLSX.utils.book_append_sheet(wb, s.ws, s.name));
            const sheetOrder = ['Summary', ...ASSIGNMENT_TYPES.map(t => typeLabel(t).substring(0, 31)), ...stuSheets.sheets.map(s => s.name)];
            wb.SheetNames = sheetOrder.filter(name => wb.SheetNames.includes(name));

            // Export
            const dateStr = new Date().toISOString().slice(0, 10);
            const wbArray = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
            const xlsxBlob = new Blob([wbArray], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
            const whereXlsx = await saveBackupJson(`new-cong-tracker-${dateStr}.xlsx`, xlsxBlob); // v32: kasama ng JSON sa "backups"
            
            const stuNote = stuSheets.hasData ? `\n\nIncludes the students: ${stuSheets.sheets.map(s => s.name).join(', ')} (${stuSheets.partCount} student part(s), ${stuSheets.personCount} people).` : '';
            alert((whereXlsx === 'folder' ? `Excel saved to the "${lastSaveFolderName || BACKUP_SUBFOLDER}" folder!\n(new-cong-tracker-${dateStr}.xlsx)` : 'Excel file exported successfully!') + stuNote);
        }

        // Import data from JSON file
        function importDataFromFile(event) {
            const file = event.target.files[0];
            if (!file) return;
            // v65: PDF schedule → PDF import (preview muna); ang JSON backup ay gaya pa rin ng dati
            if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') { handleSchedulePdfImport(event); return; }
            
            const reader = new FileReader();
            reader.onload = function(e) {
                try {
                    const data = JSON.parse(e.target.result);
                    
                    // Validate the imported data structure
                    if (!data.brothers || !Array.isArray(data.brothers)) {
                        throw new Error('Invalid file format: missing brothers data');
                    }
                    if (!data.assignments || !Array.isArray(data.assignments)) {
                        throw new Error('Invalid file format: missing assignments data');
                    }
                    
                    // Confirm before overwriting
                    const existingCount = brothers.length;
                    const importCount = data.brothers.length;
                    const assignmentCount = data.assignments.length;
                    
                    const confirmMsg = `This will replace all current data:\n\n` +
                        `Current: ${existingCount} brothers, ${assignments.length} assignments, ${people.length} in roster\n` +
                        `Import: ${importCount} brothers, ${assignmentCount} assignments` +
                        (Array.isArray(data.people) ? `, ${data.people.length} in roster` : '') + `\n\n` +
                        `Continue?`;
                    
                    if (!confirm(confirmMsg)) {
                        event.target.value = ''; // Reset file input
                        return;
                    }
                    
                    // Import the data
                    brothers = data.brothers || [];
                    assignments = data.assignments || [];
                    ensurePamSlots(); // v62
                    sundayAssignments = data.sundayAssignments || [];
                    brotherEligibility = data.brotherEligibility || {};
                    // v1.1+: roster, schedule/student parts, at settings (hindi gagalawin kung wala sa lumang backup)
                    if (Array.isArray(data.people)) people = data.people;
                    if (data.meetingEditorData && typeof data.meetingEditorData === 'object') {
                        meetingEditorData = data.meetingEditorData;
                        saveMeetingEditorData();
                    }
                    if (data.studentSettings) { studentSettings = { ...studentSettings, ...data.studentSettings }; saveStudentSettings(); }
                    if (data.meetingSettings) { meetingSettings = { ...meetingSettings, ...data.meetingSettings }; saveMeetingSettings(); }
                    if (data.nameAliases && typeof data.nameAliases === 'object') { nameAliases = { ...data.nameAliases }; saveNameAliases(); } // v64
                    
                    // Ensure eligibility is set for all brothers
                    brothers.forEach(brother => {
                        if (!brotherEligibility[brother.id]) {
                            brotherEligibility[brother.id] = {};
                            ASSIGNMENT_TYPES.forEach(type => {
                                brotherEligibility[brother.id][type] = true;
                            });
                        }
                    });
                    
                    saveData();
                    render();
                    
                    alert(`Import successful!\n\nImported ${importCount} brothers and ${assignmentCount} assignments.`);
                } catch (error) {
                    alert('Error importing data: ' + error.message);
                }
            };
            
            reader.onerror = function() {
                alert('Error reading file. Please try again.');
            };
            
            reader.readAsText(file);
            event.target.value = ''; // Reset file input for future imports
        }

        // ==================== SUNDAY VIEW ====================
function renderSundayView() {
            // v80: Weekend tab — naka-import na public talk schedule + manual na pagmamarka
            const container = document.getElementById('sundayContent');
            if (!container) return;
            const monthStr = document.getElementById('monthSelect').value;
            const [year, month] = monthStr.split('-').map(Number);
            const thursdays = getThursdaysForMonthByWeekStart(year, month);
            const list = brothers.filter(b => !b.departed).sort((a, b) => a.name.localeCompare(b.name));
            const conflicts = findPublicTalkConflicts();
            let html = `<div class="stu-toolbar">
                <button onclick="document.getElementById('weekendPdfInput').click()" class="btn-primary" title="Read a Public Talk Schedule PDF and mark the brothers automatically — shows a preview first">📥 Import Public Talk Schedule (PDF)</button>
                <span class="text-sm text-gray-600">Brothers with a public talk the Saturday before or after are kept off the 10-min talk.</span>
            </div>`;
            if (conflicts.length) html += `<div class="s38-banner">🎤 <b>${conflicts.length}</b> upcoming 10-min talk${conflicts.length === 1 ? ' is' : 's are'} next to the same brother's public talk — see the Assignments tab.</div>`;
            html += '<div class="space-y-6">';
            thursdays.forEach(thursday => {
                const wd = weekendDateFor(thursday);
                const entries = weekendEntriesInWeek(thursday);
                const title = (entries.find(e => e.title) || {}).title || '';
                const notes = [...new Set(entries.map(e => e.weekNote).filter(Boolean))];
                const roleLine = ['talk', 'away', 'chair', 'wt', 'prayer', 'other'].map(r => {
                    const names = entries.filter(e => weekendRoleOf(e) === r).map(e => (brothers.find(b => b.id === e.brotherId) || {}).name).filter(Boolean);
                    return names.length ? `<span class="wk-role wk-${r}"><b>${WEEKEND_ROLES[r].label}:</b> ${names.map(escHtml).join(', ')}</span>` : '';
                }).filter(Boolean).join('');
                html += `<div class="border rounded-lg p-4">
                    <h3 class="font-bold text-lg mb-1">Weekend: ${weekdayShort(wd)} ${new Date(wd + 'T12:00:00+08:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                        <span class="text-sm font-normal text-gray-500">· midweek ${weekdayShort(meetingISO(thursday))} ${shortDate(meetingISO(thursday))}</span></h3>
                    ${title ? `<div class="text-sm text-gray-700 mb-1">${escHtml(title)}</div>` : ''}
                    ${notes.map(n => `<div class="text-sm text-amber-700 mb-1">ℹ ${escHtml(n)}</div>`).join('')}
                    ${roleLine ? `<div class="wk-roles mb-3">${roleLine}</div>` : '<div class="text-sm text-gray-400 mb-3">No weekend parts marked yet.</div>'}
                    <div class="grid grid-cols-2 md:grid-cols-4 gap-2">`;
                list.forEach(brother => {
                    const mine = entries.filter(e => e.brotherId === brother.id);
                    const on = mine.length > 0;
                    const main = on ? weekendRoleOf(mine[0]) : '';
                    html += `<div class="flex items-center gap-2 p-2 rounded ${on ? 'bg-yellow-100' : 'hover:bg-gray-100'}">
                        <label class="flex items-center gap-2 cursor-pointer min-w-0">
                            <input type="checkbox" ${on ? 'checked' : ''} onchange="toggleSundayAssignment('${brother.id}', '${thursday}')" class="w-4 h-4">
                            <span class="text-sm truncate">${escHtml(brother.name)}</span>
                        </label>
                        ${on ? `<select class="wk-role-sel" onchange="setWeekendRole('${brother.id}', '${thursday}', this.value)" title="${escHtml(mine.map(e => WEEKEND_ROLES[weekendRoleOf(e)].label).join(' + '))}">
                            ${Object.entries(WEEKEND_ROLES).map(([k, r]) => `<option value="${k}" ${k === main ? 'selected' : ''}>${r.short}${mine.length > 1 && k === main ? ' +' : ''}</option>`).join('')}</select>` : ''}
                    </div>`;
                });
                html += `</div></div>`;
            });
            html += '</div>';
            container.innerHTML = html;
        }

        // ==================== PDF EDITOR ====================
        function getAssignedBrother(date, type) {
            const assignment = assignments.find(a => a.date === date && a.type === type);
            if (assignment) {
                const brother = brothers.find(b => b.id === assignment.brotherId);
                return brother ? brother.name : '';
            }
            return '';
        }

        // Get all assigned brothers for a type (useful for Pamumuhay which can have 2)
        function getAssignedBrothers(date, type) {
            const typeAssignments = assignments.filter(a => a.date === date && a.type === type);
            return typeAssignments.map(a => {
                const brother = brothers.find(b => b.id === a.brotherId);
                return brother ? brother.name : '—';
            });
        }

        function getMeetingEditorKey(weekDate) {
            return `week_${weekDate}`;
        }

        function saveMeetingEditorData() {
            localStorage.setItem('nc_meetingEditorData', JSON.stringify(meetingEditorData));
            syncMarkDirty(); // v72
        }

        // v51: persistent workbook-detail lookup — hindi nawawala, hindi umaasa sa re-import ng eksaktong buwan.
        // Key: Huwebes ng linggo → { malinis na pamagat (lowercase) → detail/context line }.
        let wbDetails = {};
        function saveWbDetails() { localStorage.setItem('nc_wbDetails', JSON.stringify(wbDetails)); syncMarkDirty(); }
        function loadWbDetails() { try { wbDetails = JSON.parse(localStorage.getItem('nc_wbDetails') || '{}'); } catch (e) { wbDetails = {}; } }
        function wbDetailKeyTitle(title) { return String(title || '').toLowerCase().replace(/\s+/g, ' ').trim(); } // buong pamagat (kasama ang minuto) para magkaiba ang dalawang magkaparehong-pangalan na bahagi sa isang linggo
        // v57: ang value ay string (isang bahagi) o array (parehong pamagat nang 2+ beses sa isang linggo, ayon sa pagkakasunod)
        function wbPick(v, occ) { occ = occ || 0; if (Array.isArray(v)) return v[occ] || ''; return occ === 0 ? (v || '') : ''; }
        function wbDetailFor(thursday, title, occ) {
            const k = wbDetailKeyTitle(title);
            // v57: unahin ang naka-embed na WB_CONTEXT (lib/wb-context.js — laging tama), saka ang runtime import (wbDetails)
            if (typeof WB_CONTEXT !== 'undefined' && WB_CONTEXT[thursday]) { const a = wbPick(WB_CONTEXT[thursday][k], occ); if (a) return a; }
            const live = wbDetails[thursday]; const b = live ? wbPick(live[k], occ) : ''; if (b) return b;
            return '';
        }
        // Pang-ilang bahagi ito sa linggo na may parehong pamagat (0 = una)
        function partOccurrence(parts, i) {
            const k = wbDetailKeyTitle((parts[i] || {}).title); let n = 0;
            for (let j = 0; j < i; j++) if (wbDetailKeyTitle((parts[j] || {}).title) === k) n++;
            return n;
        }
        // Context ng ministry part i: galing sa workbook muna, saka ang kopyang naka-save sa bahagi
        function partContext(thursday, parts, i) {
            const p = parts[i] || {};
            return wbDetailFor(thursday, p.title, partOccurrence(parts, i)) || p.detail || '';
        }
        // {pamagat: detail} o {pamagat: [d1, d2]} kapag umuulit ang pamagat
        function wbBucketFrom(list) {
            const b = {};
            (list || []).forEach(pp => {
                if (!pp || !pp.detail) return;
                const k = wbDetailKeyTitle(pp.title);
                b[k] = b[k] === undefined ? pp.detail : [].concat(b[k], pp.detail);
            });
            return b;
        }
        // v57: gawing "Chairman's talk" ang mga bahaging "Pahayag ng chairman" ayon sa workbook (maliban kung pinalitan mismo ng user)
        function applyChairmanTalkKinds() {
            let changed = 0;
            Object.keys(meetingEditorData).forEach(key => {
                const m = key.match(/^week_(\d{4}-\d{2}-\d{2})$/);
                if (!m) return;
                const parts = (meetingEditorData[key] || {}).ministryParts || [];
                parts.forEach((p, i) => {
                    if (!p || p.kindManual || p.kind === 'chairman') return;
                    if (isChairmanTalkText(partContext(m[1], parts, i))) { p.kind = 'chairman'; changed++; }
                });
            });
            if (changed) saveMeetingEditorData();
            return changed;
        }

        function loadMeetingEditorData() {
            const saved = localStorage.getItem('nc_meetingEditorData');
            if (saved) {
                meetingEditorData = JSON.parse(saved);
                // v11: alisin ang mga sirang key (hal. "week_NaN-NaN-NaN") mula sa lumang bersyon
                Object.keys(meetingEditorData).forEach(k => { if (/^week_/.test(k) && !/^week_\d{4}-\d{2}-\d{2}$/.test(k)) delete meetingEditorData[k]; });
            }
            loadWbDetails();
            applyChairmanTalkKinds();
        }

        function updateMeetingField(weekDate, field, value) {
            const key = getMeetingEditorKey(weekDate);
            if (!meetingEditorData[key]) meetingEditorData[key] = {};
            meetingEditorData[key][field] = value;
            if (field === 'bibleReadingName') meetingEditorData[key].bibleReadingId = ''; // manual na pangalan: tutugmain sa roster ayon sa pangalan
            saveMeetingEditorData();
        }

        function getMeetingField(weekDate, field, defaultValue = '') {
            const key = getMeetingEditorKey(weekDate);
            return meetingEditorData[key]?.[field] || defaultValue;
        }

        function addMinistryPart(weekDate) {
            const key = getMeetingEditorKey(weekDate);
            if (!meetingEditorData[key]) meetingEditorData[key] = {};
            if (!meetingEditorData[key].ministryParts) meetingEditorData[key].ministryParts = [];
            meetingEditorData[key].ministryParts.push({ title: '', name: '', assistant: '' });
            saveMeetingEditorData();
            renderPdfEditor();
        }

        function removeMinistryPart(weekDate, index) {
            const key = getMeetingEditorKey(weekDate);
            if (meetingEditorData[key]?.ministryParts) {
                meetingEditorData[key].ministryParts.splice(index, 1);
                saveMeetingEditorData();
                renderPdfEditor();
            }
        }

        function updateMinistryPart(weekDate, index, field, value) {
            const key = getMeetingEditorKey(weekDate);
            if (!meetingEditorData[key]) meetingEditorData[key] = {};
            if (!meetingEditorData[key].ministryParts) meetingEditorData[key].ministryParts = [];
            if (!meetingEditorData[key].ministryParts[index]) meetingEditorData[key].ministryParts[index] = {};
            meetingEditorData[key].ministryParts[index][field] = value;
            if (field === 'name') meetingEditorData[key].ministryParts[index].studentId = '';
            if (field === 'assistant') meetingEditorData[key].ministryParts[index].assistantId = '';
            saveMeetingEditorData();
        }

        function addLivingPart(weekDate) {
            const key = getMeetingEditorKey(weekDate);
            if (!meetingEditorData[key]) meetingEditorData[key] = {};
            if (!meetingEditorData[key].livingParts) meetingEditorData[key].livingParts = [];
            meetingEditorData[key].livingParts.push({ title: '', name: '' });
            saveMeetingEditorData();
            renderPdfEditor();
        }

        function removeLivingPart(weekDate, index) {
            const key = getMeetingEditorKey(weekDate);
            if (meetingEditorData[key]?.livingParts) {
                meetingEditorData[key].livingParts.splice(index, 1);
                saveMeetingEditorData();
                renderPdfEditor();
            }
        }

        function updateLivingPart(weekDate, index, field, value) {
            const key = getMeetingEditorKey(weekDate);
            if (!meetingEditorData[key]) meetingEditorData[key] = {};
            if (!meetingEditorData[key].livingParts) meetingEditorData[key].livingParts = [];
            if (!meetingEditorData[key].livingParts[index]) meetingEditorData[key].livingParts[index] = {};
            meetingEditorData[key].livingParts[index][field] = value;
            saveMeetingEditorData();
        }

        // Auto-resize textarea to fit content
        function autoResizeTextarea(el) {
            el.style.height = 'auto';
            el.style.height = el.scrollHeight + 'px';
        }

        // Escape HTML for textarea content (newlines are kept as-is inside textarea)
        function escNewlines(str) {
            return (str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        }

        // ==================== v60: Schedule Editor na kamukha ng S-140 ====================
        // Iisang hanay bawat linggo (oras | bahagi | label | pangalan), parehong pagkakasunod, oras at kulay ng S-140 PDF
        // (galing sa buildWeekModel). Naie-edit sa mismong puwesto ang pamagat, awit, at pangalan ng estudyante;
        // ang mga atas ng brother (Chairman, panalangin, 10-min talk, atbp.) ay galing sa Assignments tab.
        function seEsc(v) { return escHtml(v == null ? '' : v); }
        function seRerender() { const y = window.scrollY; renderPdfEditor(); window.scrollTo(0, y); }
        function seTitleInput(thursday, where, i, value, ph) {
            return `<textarea class="se-in se-title" rows="1" oninput="autoResizeTextarea(this)" onchange="seEditTitle('${thursday}', '${where}', ${i}, this.value)" placeholder="${seEsc(ph)}">${escNewlines(value || '')}</textarea>`;
        }
        function seNameInput(onchange, value, ph) {
            return `<input type="text" class="se-in se-namein" value="${seEsc(value)}" onchange="${onchange}" placeholder="${seEsc(ph)}">`;
        }
        // Pagpalit ng pamagat: kapag nagbago ang minuto, kinukuwenta ulit ang oras ng buong linggo
        function seEditTitle(thursday, where, i, value) {
            const md = meetingEditorData[getMeetingEditorKey(thursday)] || {};
            let old = '';
            if (where === 'part1') { old = md.part1Title; updateMeetingField(thursday, 'part1Title', value); }
            else if (where === 'ministry') { old = ((md.ministryParts || [])[i] || {}).title; updateMinistryPart(thursday, i, 'title', value); }
            else if (where === 'living') { old = md['pamumuhayTitle' + i]; updateMeetingField(thursday, 'pamumuhayTitle' + i, value); }
            else if (where === 'livingExtra') { old = ((md.livingParts || [])[i] || {}).title; updateLivingPart(thursday, i, 'title', value); }
            if (titleMinutes(old) !== titleMinutes(value) || (where === 'living' && isLocalNeedsTitle(old) !== isLocalNeedsTitle(value))) seRerender();
        }
        function seWeekHtml(thursday) {
            const m = buildWeekModel(thursday);
            const md = meetingEditorData[getMeetingEditorKey(thursday)] || {};
            const parts = md.ministryParts || [];
            const EM = '<span class="se-empty" title="Assign this in the Assignments tab">—</span>';
            const plain = v => (String(v || '').trim() ? seEsc(v) : EM);
            let h = `<div class="se-week${m.noMeeting ? ' se-nomtg' : ''}" id="se-wk-${thursday}">`;
            h += `<div class="se-head">
                <div class="se-date"><span>${seEsc(m.dateLabel)}</span><span class="se-pipe">|</span>
                    <input type="text" class="se-in se-bible" value="${seEsc(md.bibleReading || '')}" onchange="updateMeetingField('${thursday}', 'bibleReading', this.value)" placeholder="Bible reading">
                    ${m.type === 'co' ? '<span class="se-co">· DALAW NG TAGAPANGASIWA NG SIRKITO</span>' : ''}</div>
                ${m.noMeeting ? '' : `<div class="se-lbl">Chairman:</div><div class="se-name">${plain(m.chairman)}</div>`}
            </div>`;
            if (!m.noMeeting) h += `<div class="se-s89wk"><button class="btn-secondary text-sm" title="Make the S-89 slips for this week only (replaces old slips if a name changed)" onclick="exportS89For('${thursday}', undefined, this)">🧾 S-89 this week</button></div>`;
            h += `<div class="se-wt">${renderWeekTypeControls(thursday)}</div>`;
            if (m.noMeeting) {
                return h + `<div class="se-nomtg-bar">WALANG PULONG${m.reasonTG ? ' — ' + seEsc(m.reasonTG.toUpperCase()) : ''}</div></div>`;
            }
            const BAR = { kayaman: ['KAYAMANAN MULA SA SALITA NG DIYOS', 'se-k'], ministry: ['MAGING MAHUSAY SA MINISTERYO', 'se-m'], living: ['PAMUMUHAY BILANG KRISTIYANO', 'se-l'] };
            const bar = key => `<div class="se-row se-barrow"><div class="se-bar ${BAR[key][1]}">${BAR[key][0]}</div></div>`;
            const addRow = (fn, note) => `<div class="se-row se-addrow"><div></div><div class="se-tcell">${note ? `<span class="se-note">${note}</span>` : ''}<button class="se-add" onclick="${fn}('${thursday}')">+ Add part</button></div></div>`;
            const lastMin = m.rows.map(r => r.sec).lastIndexOf('ministry');
            let lastLiv = -1;
            m.rows.forEach((r, k) => { if (r.ed && (r.ed.t === 'living' || r.ed.t === 'livingExtra')) lastLiv = k; });
            let sec = '';
            m.rows.forEach((r, k) => {
                if (r.sec !== sec) {
                    if (r.sec === 'living' && lastMin < 0) h += bar('ministry') + addRow('addMinistryPart', 'No parts yet — use 📥 Import Workbook, or');
                    sec = r.sec;
                    if (BAR[sec]) h += bar(sec);
                }
                const ed = r.ed || {};
                const num = r.num ? `<span class="se-num">${r.num}.</span>` : '';
                const minTxt = r.dispMin ? ` <span class="se-min">(${r.dispMin} min.)</span>` : '';
                let title, label = r.label || '', names = '', x = '', ctx = '';
                if (ed.t === 'song') {
                    title = `<span>Awit</span><input type="text" class="se-in se-song" value="${seEsc(md[ed.f] || '')}" onchange="updateMeetingField('${thursday}', '${ed.f}', this.value)" placeholder="#">`;
                } else if (ed.t === 'part1') {
                    title = num + seTitleInput(thursday, 'part1', 0, md.part1Title, 'Title (10 min.)');
                } else if (ed.t === 'ministry') {
                    title = num + seTitleInput(thursday, 'ministry', ed.i, (parts[ed.i] || {}).title, 'Title (3 min.)');
                } else if (ed.t === 'living') {
                    title = num + seTitleInput(thursday, 'living', ed.i, md['pamumuhayTitle' + ed.i] || '', 'Title (15 min.)');
                } else if (ed.t === 'livingExtra') {
                    title = num + seTitleInput(thursday, 'livingExtra', ed.i, ((md.livingParts || [])[ed.i] || {}).title, 'Title (5 min.)');
                } else {
                    title = num + `<span>${seEsc(r.text)}${minTxt}</span>`;
                }
                if (ed.t === 'bible') {
                    names = seNameInput(`updateMeetingField('${thursday}', 'bibleReadingName', this.value)`, md.bibleReadingName || '', 'Student');
                } else if (ed.t === 'ministry') {
                    const p = parts[ed.i] || {};
                    const kind = getPartKind(p), K = STUDENT_KINDS[kind] || STUDENT_KINDS.unknown;
                    if (kind === 'chairman') {
                        names = `<span class="se-chair" title="Chairman's talk — the chairman gives this part. No student, no S-89 slip.">🎤 ${plain(m.chairman)}</span>`;
                    } else {
                        names = seNameInput(`updateMinistryPart('${thursday}', ${ed.i}, 'name', this.value)`, p.name || '', kind === 'discussion' ? 'Elder / MS' : 'Student');
                        if (K.assistant) names += `<span class="se-slash">/</span>` + seNameInput(`updateMinistryPart('${thursday}', ${ed.i}, 'assistant', this.value)`, p.assistant || '', 'Assistant');
                    }
                    if (!isLeaderKind(kind)) ctx = partContext(thursday, parts, ed.i);
                    if (parts.length > 1) x = `<button class="se-x" title="Remove this part" onclick="removeMinistryPart('${thursday}', ${ed.i})">✕</button>`;
                } else if (ed.t === 'livingExtra') {
                    names = seNameInput(`updateLivingPart('${thursday}', ${ed.i}, 'name', this.value)`, ((md.livingParts || [])[ed.i] || {}).name || '', 'Name');
                    x = `<button class="se-x" title="Remove this part" onclick="removeLivingPart('${thursday}', ${ed.i})">✕</button>`;
                } else if (ed.t === 'living' && isLocalNeedsSlot(thursday, ed.i)) {
                    names = seLocalNeedsInput(thursday, ed.i); // v67: text field (TBA ang default)
                } else if ('names' in r) {
                    names = r.names === 'TBA' ? '<span class="se-tba" title="Local Needs — no one assigned yet">TBA</span>' : plain(r.names);
                }
                h += `<div class="se-row${x ? ' se-has-x' : ''}">
                    <div class="se-time">${seEsc(r.time)}</div>
                    <div class="se-tcell">${title}${ctx ? `<div class="se-ctx" title="From the workbook — the context of this part">↳ ${seEsc(ctx)}</div>` : ''}</div>
                    <div class="se-lbl">${seEsc(label)}</div>
                    <div class="se-name">${names}${x}</div>
                </div>`;
                if (k === lastMin) h += addRow('addMinistryPart');
                if (k === lastLiv) h += addRow('addLivingPart');
            });
            return h + renderWeekTimingSummary(thursday) + `</div>`;
        }
        // ==================== v67: Lokal na Pangangailangan — text field sa Schedule Editor ====================
        // TBA ang default (hindi ito ina-auto-assign). Malayang text: kapag eksaktong pangalan ng brother sa Assignments list,
        // nagiging atas ito sa grid (parehong slot, bilang sa atas); kung iba (hal. "Update ng Lupong Tagapamahala"),
        // itinatabi bilang text at iyon ang lalabas sa S-140. Blangko = TBA.
        function seLocalNeedsInput(thursday, slot) {
            const md = meetingEditorData[getMeetingEditorKey(thursday)] || {};
            const cur = pamAssignmentAt(thursday, slot);
            const bro = cur ? brothers.find(b => b.id === cur.brotherId) : null;
            const val = bro ? bro.name : String(md['pamumuhayName' + slot] || '');
            const tip = bro ? 'Assigned in the Assignments tab. Type another name or text, or clear it for TBA.'
                : val ? 'Shown on the S-140 as typed (not a brother in the Assignments list). Clear it for TBA.'
                : 'Local Needs — TBA until the elders decide. Type a brother\'s name, or any text (e.g. Update ng Lupong Tagapamahala).';
            return `<input type="text" class="se-in se-namein se-lnin" value="${seEsc(val)}" placeholder="TBA" title="${seEsc(tip)}" onchange="seSetLocalNeedsText('${thursday}', ${slot}, this.value)">`;
        }
        function seSetLocalNeedsText(thursday, slot, value) {
            const text = String(value || '').replace(/\s+/g, ' ').trim();
            const cur = pamAssignmentAt(thursday, slot);
            const md = getWeekData(thursday);
            const key = 'pamumuhayName' + slot;
            const curBro = cur ? brothers.find(b => b.id === cur.brotherId) : null;
            if (curBro && normalizeBrotherName(curBro.name) === normalizeBrotherName(text)) return; // walang nagbago
            const b = text ? brothers.find(x => x.name && normalizeBrotherName(x.name) === normalizeBrotherName(text)) : null;
            if (b) {
                const other = assignments.find(a => a.date === thursday && a.type === 'Pamumuhay' && a !== cur && a.brotherId === b.id);
                if (other) { alert(`${b.name} already has the other Living as Christians part this week.\n\nType another name, or change that part in the Assignments tab first.`); seRerender(); return; }
                if (getBrotherCategory(b) !== 'Elder' &&
                    !confirm(`According to the S-38, Local Needs (Lokal na Pangangailangan) must be handled by an elder.\n\n${b.name} is ${getBrotherCategory(b)}. Assign anyway?`)) { seRerender(); return; }
                if (!confirmSpacing(b.id, thursday, 'Pamumuhay')) { seRerender(); return; }
                const monthCount = assignments.filter(a => a.brotherId === b.id && a.date.startsWith(thursday.slice(0, 7)) && a !== cur).length;
                if (monthCount >= 3 && !confirm(`${b.name} already has ${monthCount} assignments this month (limit 3).\n\nAssign Local Needs anyway?`)) { seRerender(); return; }
            }
            pushAssignmentUndoState(true);
            if (cur) assignments = assignments.filter(a => a !== cur);
            if (b) {
                assignments.push({ id: `assignment-${Date.now()}-${Math.random()}`, date: thursday, type: 'Pamumuhay', brotherId: b.id, slot });
                delete md[key];
            } else if (text) {
                md[key] = text;
            } else {
                delete md[key];
            }
            saveData();
            saveMeetingEditorData();
            seRerender();
        }

        // ==================== v63: sticky na bar sa Schedule Editor (lumipat ng linggo/buwan nang hindi nag-i-scroll pataas) ====================
        const SE_MON = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        function seWeekChipLabel(thursday) {
            const t = new Date(thursday + 'T12:00:00+08:00');
            const mon = new Date(t.getTime() - 3 * 86400000), sun = new Date(t.getTime() + 3 * 86400000);
            return mon.getMonth() === sun.getMonth()
                ? `${SE_MON[mon.getMonth() + 1]} ${mon.getDate()}-${sun.getDate()}`
                : `${SE_MON[mon.getMonth() + 1]} ${mon.getDate()} – ${SE_MON[sun.getMonth() + 1]} ${sun.getDate()}`;
        }
        function renderSeNav(thursdays, monthLabel) {
            const bar = document.getElementById('seNavBar');
            if (!bar) return;
            const chips = thursdays.map(t => {
                const m = buildWeekModel(t);
                let cls = 'se-chip', tip = weekRangeLabel(t), mark = '';
                if (m.noMeeting) { cls += ' se-chip-off'; tip += ' — no meeting'; mark = ' 🚫'; }
                else {
                    if (m.type === 'co') { tip += ' — CO visit'; mark = ' 🧳'; }
                    if (m.missingNames) { tip += ` — ${m.missingNames} still without a name`; mark += ` <span class="se-chip-dot" aria-hidden="true">●</span>`; }
                }
                return `<button type="button" class="${cls}" data-thu="${t}" title="${seEsc(tip)}" onclick="seJumpToWeek('${t}')">${seEsc(seWeekChipLabel(t))}${mark}</button>`;
            }).join('');
            bar.innerHTML = `<div class="se-nav-month">
                    <button type="button" class="se-nav-btn" title="Previous month" onclick="seShiftMonth(-1)">‹</button>
                    <span class="se-nav-label">${seEsc(monthLabel)}</span>
                    <button type="button" class="se-nav-btn" title="Next month" onclick="seShiftMonth(1)">›</button>
                </div>
                <div class="se-nav-weeks">${chips}</div>
                <div class="se-nav-actions">
                    <button type="button" class="se-nav-btn" title="Back to the top" onclick="seScrollTop()">↑ Top</button>
                    <button type="button" class="btn-primary se-nav-export" title="Export the whole month as an S-140 PDF" onclick="exportS140Pdf()">📄 Export S-140</button>
                </div>`;
            seUpdateActiveChip();
        }
        function seBarHeight() { const bar = document.getElementById('seNavBar'); return bar ? bar.offsetHeight : 0; }
        function seJumpToWeek(thursday) {
            const el = document.getElementById('se-wk-' + thursday);
            if (!el) return;
            const y = el.getBoundingClientRect().top + window.scrollY - seBarHeight() - 8;
            window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
        }
        function seScrollTop() { window.scrollTo({ top: 0, behavior: 'smooth' }); }
        function seShiftMonth(delta) {
            const el = document.getElementById('monthSelect');
            if (!el || !/^\d{4}-\d{2}$/.test(el.value || '')) return;
            el.value = addMonthsKey(el.value, delta);
            updateGridStartMonth();
            render();
            const view = document.getElementById('pdfEditorView');
            if (view) window.scrollTo({ top: Math.max(0, view.getBoundingClientRect().top + window.scrollY - 8), behavior: 'smooth' });
        }
        // naka-highlight ang linggong kasalukuyang nakikita sa ilalim ng bar
        function seUpdateActiveChip() {
            if (currentView !== 'pdfEditor') return;
            const bar = document.getElementById('seNavBar');
            if (!bar) return;
            const chips = [...bar.querySelectorAll('.se-chip')];
            if (!chips.length) return;
            const line = bar.getBoundingClientRect().bottom + 24;
            let active = chips[0];
            chips.forEach(c => {
                const el = document.getElementById('se-wk-' + c.dataset.thu);
                if (el && el.getBoundingClientRect().top <= line) active = c;
            });
            chips.forEach(c => c.classList.toggle('se-chip-on', c === active));
        }
        let seScrollHooked = false, seScrollTick = false;
        function seHookScroll() {
            if (seScrollHooked || typeof window.addEventListener !== 'function') return;
            seScrollHooked = true;
            window.addEventListener('scroll', () => {
                if (seScrollTick) return;
                seScrollTick = true;
                requestAnimationFrame(() => { seScrollTick = false; seUpdateActiveChip(); });
            }, { passive: true });
        }

        function renderPdfEditor() {
            loadMeetingEditorData();
            const monthStr = document.getElementById('monthSelect').value;
            const [year, month] = monthStr.split('-').map(Number);
            const monthNames = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
            document.getElementById('pdfMonthYearLabel').textContent = `${monthNames[month]} ${year}`;
            const congHeader = document.getElementById('congNameHeader');
            if (congHeader) congHeader.textContent = meetingSettings.congName ? meetingSettings.congName.toUpperCase() : '[PANGALAN NG KONGREGASYON]';
            renderMeetingSettingsPanel();
            renderSpecialWeeksPanel();
            const thursdays = getThursdaysForMonthByWeekStart(year, month);
            const container = document.getElementById('meetingWeeksContainer');
            container.innerHTML = thursdays.length ? thursdays.map(seWeekHtml).join('<div class="se-sep"></div>') : '<div class="stu-empty">No weeks in this month.</div>';
            container.querySelectorAll('textarea.se-in').forEach(el => { if (el.offsetParent !== null) autoResizeTextarea(el); });
            renderSeNav(thursdays, `${monthNames[month]} ${year}`); // v63
            seHookScroll();
        }
        // ==================== WORKBOOK IMPORT (EPUB) ====================
        const WB_MONTHS_TG = { 'ENERO':1,'PEBRERO':2,'MARSO':3,'ABRIL':4,'MAYO':5,'HUNYO':6,'HULYO':7,
            'AGOSTO':8,'SETYEMBRE':9,'SEPTYEMBRE':9,'OKTUBRE':10,'NOBYEMBRE':11,'DISYEMBRE':12 };

        function wbStripTags(s) { return (s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(); }

        function wbCleanTitle(t) {
            return (t || '').replace(/^\d+\.\s*/, '').replace(/\s*\(\d+\s*min\.?\)\s*/i, '').trim();
        }

        function wbTitleWithMin(rawTitle, minutes) {
            const base = wbCleanTitle(rawTitle);
            return minutes ? `${base} (${minutes} min.)` : base;
        }

function wbWeekToThursday(label, ctx) {
            // v30: kailangan ang "BUWAN ARAW" sa simula (hal. "ENERO 4-10"); ang cover page ("…Enero-Pebrero 2027") ay nilalaktawan
            const up = (label || '').toUpperCase().trim();
            const m = up.match(/^([A-ZÑ]+)\s+(\d{1,2})(?!\d)/);
            if (!m) return null;
            const month = WB_MONTHS_TG[m[1]];
            const day = parseInt(m[2], 10);
            if (!month || day < 1 || day > 31) return null;
            let year;
            const ym = up.match(/(\d{4})/);
            if (ym) year = parseInt(ym[1], 10);                       // tahasang taon sa label (hal. "DISYEMBRE 28, 2026–ENERO 3, 2027")
            else if (ctx && ctx.year) {
                // taon ng workbook (mula sa cover / pangalan ng file); kung tumawid ng taon (Dis sa isyung Ene, o Ene sa isyung Nob)
                year = ctx.year;
                const diff = month - (ctx.month || month);
                if (diff > 6) year -= 1; else if (diff < -6) year += 1;
            } else {
                // walang ibang palatandaan: ang taon na pinakamalapit sa ngayon
                const [ty, tm] = manilaTodayISO().split('-').map(Number);
                year = ty;
                const diff = month - tm;
                if (diff > 6) year -= 1; else if (diff < -6) year += 1;
            }
            const mon = new Date(Date.UTC(year, month - 1, day));
            if (mon.getUTCMonth() !== month - 1 || mon.getUTCDate() !== day) return null;   // hal. PEBRERO 30
            const thu = new Date(mon.getTime() + 3 * 86400000);
            return `${thu.getUTCFullYear()}-${String(thu.getUTCMonth() + 1).padStart(2, '0')}-${String(thu.getUTCDate()).padStart(2, '0')}`;
        }
        // v30: taon at unang buwan ng workbook — mula sa cover page ("…Enero-Pebrero 2027"), sa .opf, o sa pangalan ng file (mwb_TG_202701)
        function wbIssueContext(fileName, coverText) {
            const fm = String(fileName || '').match(/(?:^|[^\d])(20\d{2})(0[1-9]|1[0-2])(?!\d)/);
            if (fm) return { year: +fm[1], month: +fm[2] };
            const up = String(coverText || '').toUpperCase();
            const y = up.match(/(20\d{2})/);
            if (!y) return null;
            const mm = Object.keys(WB_MONTHS_TG).map(k => ({ k, i: up.indexOf(k) })).filter(x => x.i >= 0).sort((a, b) => a.i - b.i)[0];
            return { year: +y[1], month: mm ? WB_MONTHS_TG[mm.k] : 0 };
        }
        // v30: ang Huwebes na maling nakuha ng lumang bersyon (laging 2026) — para malinis ang naiwang maling linggo
        function wbLegacyThursday(label) {
            const up = (label || '').toUpperCase();
            const m = up.match(/([A-ZÑ]+)\s+(\d+)/);
            if (!m || /\d{4}/.test(up)) return null;
            const month = WB_MONTHS_TG[m[1]], day = parseInt(m[2], 10);
            if (!month || day > 31) return null;
            const mon = new Date(Date.UTC(2026, month - 1, day));
            const thu = new Date(mon.getTime() + 3 * 86400000);
            return `${thu.getUTCFullYear()}-${String(thu.getUTCMonth() + 1).padStart(2, '0')}-${String(thu.getUTCDate()).padStart(2, '0')}`;
        }

        function wbParseWeek(html) {
            const h1 = html.match(/<h1[^>]*>(.*?)<\/h1>/s);
            const weekLabel = h1 ? wbStripTags(h1[1]) : '';
            const h2 = html.match(/<h2[^>]*>.*?<strong><a[^>]*>(.*?)<\/a><\/strong>/s);
            const bible = h2 ? wbStripTags(h2[1]) : '';
            const songs = [...html.matchAll(/Awit Blg\.\s*(\d+)/g)].map(m => m[1]);
            const wheatI = html.indexOf('dc-icon--wheat');
            const sheepI = html.indexOf('dc-icon--sheep');
            const parts = [];
            for (const mm of html.matchAll(/<h3[^>]*data-pid="(\d+)"[^>]*>(.*?)<\/h3>/gs)) {
                const pos = mm.index;
                const title = wbStripTags(mm[2]);
                const after = html.slice(mm.index + mm[0].length, mm.index + mm[0].length + 1500);
                // v48: buong detail line (unang <p> sa ilalim ng pamagat, hanggang sa susunod na h3) — konteksto ng bahagi
                const stopH3 = after.search(/<h3\b/);
                const seg = stopH3 === -1 ? after : after.slice(0, stopH3);
                const pm = seg.match(/<p\b[^>]*>([\s\S]*?)<\/p>/);
                const detail = pm ? wbStripTags(pm[1]) : '';
                const mIn = title.match(/\((\d+)\s*min\.?\)/);
                const mAf = detail.match(/\((\d+)\s*min\.?\)/);
                const minutes = mIn ? mIn[1] : (mAf ? mAf[1] : '');
                const sec = pos < wheatI ? 'kayaman' : (pos < sheepI ? 'ministry' : 'living');
                parts.push({ title, minutes, sec, note: detail, detail });
            }
            return { weekLabel, bible, songs, parts };
        }

        // v52: awtomatikong basahin ang mga naka-bundle na workbook EPUB sa workbooks/ para LAGING may context,
        // hindi na umaasa sa manu-manong re-import ng tamang buwan. Pinupunan LANG ang wbDetails lookup — hindi
        // ginagalaw ang assignments, pangalan, o meetingEditorData. Tumatakbo tuwing bubukas ang app.
        const BUNDLED_WORKBOOKS = ['workbooks/mwb_TG_202609.epub', 'workbooks/mwb_TG_202611.epub', 'workbooks/mwb_TG_202701.epub', 'workbooks/mwb_TG_202703.epub'];
        async function autoLoadBundledWorkbooks() {
            if (typeof JSZip === 'undefined') return;
            let added = 0;
            for (const url of BUNDLED_WORKBOOKS) {
                try {
                    const resp = await fetch(url);
                    if (!resp.ok) continue;
                    const zip = await JSZip.loadAsync(await resp.arrayBuffer());
                    const weekly = Object.keys(zip.files)
                        .filter(n => /OEBPS\/\d{9}\.xhtml$/.test(n) && !n.includes('extracted') && !n.endsWith('400.xhtml'))
                        .sort();
                    let coverText = '';
                    const opfName = Object.keys(zip.files).find(n => /\.opf$/i.test(n));
                    if (opfName) { const o = await zip.files[opfName].async('string'); const t = o.match(/<dc:title[^>]*>([^<]*)/); if (t) coverText += t[1] + ' '; }
                    const issue = wbIssueContext(url.split('/').pop(), coverText);
                    for (const name of weekly) {
                        const d = wbParseWeek(await zip.files[name].async('string'));
                        const thu = wbWeekToThursday(d.weekLabel, issue);
                        if (!thu) continue;
                        const nb = wbBucketFrom(d.parts.filter(p => p.sec === 'ministry').map(p => ({ title: wbTitleWithMin(p.title, p.minutes), detail: p.detail }))
                            .concat(d.parts.filter(p => p.sec === 'living' && /^\d+\./.test(p.title) && !/Pag-aaral ng Kongregasyon/i.test(p.title))
                                .map(p => ({ title: 'living|' + wbTitleWithMin(p.title, p.minutes), detail: p.detail }))));
                        if (JSON.stringify(nb) !== JSON.stringify(wbDetails[thu] || {})) { wbDetails[thu] = nb; added++; }
                    }
                } catch (e) { /* file:// o walang workbook — laktawan nang tahimik */ }
            }
            if (added) { saveWbDetails(); applyChairmanTalkKinds(); render(); }
        }

        async function handleWorkbookImport(event) {
            const file = event.target.files[0];
            if (!file) return;
            event.target.value = '';
            if (typeof JSZip === 'undefined') { alert('ZIP library not loaded. Refresh the page and try again.'); return; }
            try {
                const zip = await JSZip.loadAsync(file);
                const weekly = Object.keys(zip.files)
                    .filter(n => /OEBPS\/\d{9}\.xhtml$/.test(n) && !n.includes('extracted') && !n.endsWith('400.xhtml'))
                    .sort();
                const weeks = [];
                // v30: alamin ang taon ng workbook (hindi na laging 2026)
                let coverText = '';
                const opfName = Object.keys(zip.files).find(n => /\.opf$/i.test(n));
                if (opfName) { const o = await zip.files[opfName].async('string'); const t = o.match(/<dc:title[^>]*>([^<]*)/); if (t) coverText += t[1] + ' '; }
                const coverName = Object.keys(zip.files).find(n => /OEBPS\/\d{6}000\.xhtml$/.test(n));
                if (coverName) { const c = await zip.files[coverName].async('string'); const h = c.match(/<h1[^>]*>(.*?)<\/h1>/s); if (h) coverText += wbStripTags(h[1]); }
                const issue = wbIssueContext(file.name, coverText);
                for (const name of weekly) {
                    const content = await zip.files[name].async('string');
                    const d = wbParseWeek(content);
                    const thu = wbWeekToThursday(d.weekLabel, issue);
                    if (!thu) continue;
                    const kayaman = d.parts.filter(p => p.sec === 'kayaman');
                    const part1 = kayaman.find(p => /^1\./.test(p.title));
                    const ministry = d.parts.filter(p => p.sec === 'ministry');
                    const living = d.parts.filter(p => p.sec === 'living' && /^\d+\./.test(p.title) && !/Pag-aaral ng Kongregasyon/i.test(p.title));
                    weeks.push({
                        thursday: thu,
                        legacyThursday: wbLegacyThursday(d.weekLabel),
                        weekLabel: d.weekLabel,
                        bibleReading: d.bible,
                        openingSong: d.songs[0] || '',
                        middleSong: d.songs[1] || '',
                        closingSong: d.songs[2] || '',
                        part1Title: part1 ? wbTitleWithMin(part1.title, part1.minutes) : '',
                        ministryParts: ministry.map(p => ({ title: wbTitleWithMin(p.title, p.minutes), name: '', assistant: '', kind: detectPartKind(p.title, p.note), detail: p.detail || '' })),
                        pamumuhayTitles: living.map(p => wbTitleWithMin(p.title, p.minutes)),
                        livingDetails: living.map(p => ({ title: 'living|' + wbTitleWithMin(p.title, p.minutes), detail: p.detail || '' }))
                    });
                }
                if (weeks.length === 0) { alert('No weekly schedules were found in this EPUB.'); return; }
                workbookPreview = weeks;
                renderWorkbookPreview();
                document.getElementById('workbookModal').classList.remove('hidden');
                document.body.classList.add('modal-open');
            } catch (e) {
                alert('Error reading workbook: ' + e.message);
            }
        }

        function renderWorkbookPreview() {
            const container = document.getElementById('workbookContent');
            const summary = document.getElementById('workbookSummary');
            const weeks = workbookPreview || [];
            const nice = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
            if (summary) summary.textContent = `${weeks.length} week(s) found — ${nice(dispISO(weeks[0].thursday))} to ${nice(dispISO(weeks[weeks.length-1].thursday))}. Only empty fields will be filled (manual entries preserved).`;
            let html = '';
            weeks.forEach(w => {
                html += `<div class="mb-3 border border-gray-200 rounded-lg p-3">
                    <div class="font-bold text-gray-900">${w.weekLabel} <span class="text-xs text-gray-500">(Thu ${nice(w.thursday)})</span></div>
                    <div class="text-xs text-gray-600 mb-1">${w.bibleReading} &bull; Awit ${w.openingSong}/${w.middleSong}/${w.closingSong}</div>
                    <div class="text-sm text-gray-800">1. ${w.part1Title}</div>
                    ${w.ministryParts.map(p => `<div class="text-sm text-gray-700" style="padding-left:10px;">- ${p.title}${p.detail ? `<div class="text-xs text-gray-500" style="padding-left:12px;font-style:italic;">↳ ${p.detail}</div>` : ''}</div>`).join('')}
                    ${w.pamumuhayTitles.map(t => `<div class="text-sm text-gray-700" style="padding-left:10px;">- ${t}</div>`).join('')}
                </div>`;
            });
            container.innerHTML = html;
        }

        // v61: pinupunan ang mga BLANKONG field ng linggo mula sa workbook (pareho para sa Import at sa naka-bundle na workbook)
        function mergeWorkbookWeeks(weeks) {
            weeks.forEach(w => {
                const key = getMeetingEditorKey(w.thursday);
                if (!meetingEditorData[key]) meetingEditorData[key] = {};
                const md = meetingEditorData[key];
                const setIfEmpty = (field, val) => {
                    if (val && (md[field] === undefined || md[field] === '' || md[field] === null)) md[field] = val;
                };
                setIfEmpty('bibleReading', w.bibleReading);
                setIfEmpty('openingSong', w.openingSong);
                setIfEmpty('middleSong', w.middleSong);
                setIfEmpty('closingSong', w.closingSong);
                setIfEmpty('part1Title', w.part1Title);
                if ((!md.ministryParts || md.ministryParts.length === 0) && w.ministryParts.length > 0) {
                    md.ministryParts = w.ministryParts.map(p => ({ title: p.title, name: '', assistant: '', kind: p.kind, detail: p.detail || '' }));
                } else if (md.ministryParts && md.ministryParts.length && w.ministryParts.length) {
                    // v48: backfill EMPTY detail lang sa mga existing part (title-matched, else positional) — hindi ginagalaw ang pangalan/assignment
                    const normT = t => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();
                    md.ministryParts.forEach((mp, i) => {
                        if (!mp || (mp.detail !== undefined && mp.detail !== '')) return;
                        const same = w.ministryParts.filter(wp => normT(wp.title) === normT(mp.title));
                        const match = same[partOccurrence(md.ministryParts, i)] || w.ministryParts[i];
                        if (match && match.detail) mp.detail = match.detail;
                    });
                }
                w.pamumuhayTitles.forEach((t, i) => {
                    const f = 'pamumuhayTitle' + i;
                    if (t && (md[f] === undefined || md[f] === '' || md[f] === 'Pamumuhay')) md[f] = t;
                });
                // v51: itago ang context sa persistent lookup (lahat ng linggo sa EPUB), para lumabas kahit hindi i-re-import ulit
                if (w.ministryParts && w.ministryParts.length) {
                    wbDetails[w.thursday] = wbBucketFrom(w.ministryParts.concat(w.livingDetails || []));
                }
            });
        }

        // v61: mga linggong hindi pa na-i-import pero nasa naka-bundle na workbook (lib/wb-context.js) —
        // pinupunan ang pamagat, awit, at mga bahagi para alam ng app kung ilan ang bahagi (hal. 2 sa Living as Christians).
        // Linggong ito pataas lang, at kung wala pang laman ang linggo (hindi ginagalaw ang na-import o na-edit na).
        function fillWeeksFromBuiltInWorkbook() {
            if (typeof WB_WEEKS === 'undefined') return 0;
            const fromThu = thursdayOfWeek(manilaTodayISO());
            const list = [];
            Object.keys(WB_WEEKS).sort().forEach(thu => {
                if (thu < fromThu) return;
                const md = meetingEditorData[getMeetingEditorKey(thu)];
                if (md && (md.part1Title || (md.ministryParts || []).length)) return;
                const W = WB_WEEKS[thu];
                list.push({
                    thursday: thu, bibleReading: W.b || '',
                    openingSong: (W.s || [])[0] || '', middleSong: (W.s || [])[1] || '', closingSong: (W.s || [])[2] || '',
                    part1Title: W.p1 || '',
                    ministryParts: (W.m || []).map(([t, d]) => ({ title: t, name: '', assistant: '', kind: detectPartKind(t, d), detail: d || '' })),
                    pamumuhayTitles: (W.l || []).map(x => x[0]),
                    livingDetails: (W.l || []).map(([t, d]) => ({ title: 'living|' + t, detail: d || '' }))
                });
            });
            if (!list.length) return 0;
            mergeWorkbookWeeks(list);
            applyChairmanTalkKinds();
            saveMeetingEditorData();
            saveWbDetails();
            return list.length;
        }

        function applyWorkbookImport() {
            const weeks = workbookPreview || [];
            if (weeks.length === 0) { closeWorkbookModal(); return; }
            loadMeetingEditorData();
            // v30: alisin ang mga linggong maling nailagay ng lumang bersyon sa 2026 (hal. Ene–Peb 2027 → Ene–Peb 2026),
            // pero kung galing lang sa workbook ang laman (walang pangalan, parehong pamagat)
            const movedOff = [];
            weeks.forEach(w => {
                if (!w.legacyThursday || w.legacyThursday === w.thursday) return;
                const lk = getMeetingEditorKey(w.legacyThursday);
                const old = meetingEditorData[lk];
                if (!old || !w.part1Title || old.part1Title !== w.part1Title) return;
                const hasName = Object.entries(old).some(([f, v]) => /(Name|Id|^chairman|^name|^assistant)$/i.test(f) && v) ||
                    (old.ministryParts || []).some(p => p && (p.name || p.assistant || p.studentId || p.assistantId));
                if (hasName) return;
                delete meetingEditorData[lk];
                movedOff.push(w.legacyThursday);
            });
            mergeWorkbookWeeks(weeks);
            applyChairmanTalkKinds();
            saveMeetingEditorData();
            saveWbDetails();
            workbookPreview = null;
            closeWorkbookModal();
            if (currentView === 'pdfEditor') renderPdfEditor();
            if (currentView === 'students') renderStudentsView();
            const nice = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
            alert(`Workbook imported! Filled in the empty fields for ${weeks.length} week(s): ${nice(dispISO(weeks[0].thursday))} to ${nice(dispISO(weeks[weeks.length - 1].thursday))}.\nNames still come from the Assignments and Students tabs.` +
                (movedOff.length ? `\n\nAlso cleaned ${movedOff.length} week(s) that an earlier import put in the wrong year (${nice(movedOff[0])} – ${nice(movedOff[movedOff.length - 1])}).` : ''));
        }


        // ==================== v64: IMPORT SCHEDULE (PDF) ====================
        // Binabasa ang "Midweek Meeting Schedule" PDF (hal. galing sa ibang app) at pinapalitan ang mga pangalan
        // ayon sa file. Laging may preview muna; ang nasa file ang masusunod. Ang mga awit at pamagat ay hindi ginagalaw.
        let nameAliases = {};   // normName(pangalan sa PDF) → pangalan sa roster
        function loadNameAliases() { try { nameAliases = JSON.parse(localStorage.getItem('nc_nameAliases') || '{}') || {}; } catch (e) { nameAliases = {}; } }
        function saveNameAliases() { localStorage.setItem('nc_nameAliases', JSON.stringify(nameAliases)); syncMarkDirty(); }

        let pdfJsPromise = null;
        function loadPdfJs() {
            if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
            if (!pdfJsPromise) pdfJsPromise = new Promise((resolve, reject) => {
                const sc = document.createElement('script');
                sc.src = 'lib/pdf.min.js';
                sc.onload = () => {
                    const lib = window.pdfjsLib || window['pdfjs-dist/build/pdf'];
                    if (!lib) { pdfJsPromise = null; reject(new Error('The PDF library (lib/pdf.min.js) did not load.')); return; }
                    lib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
                    resolve(lib);
                };
                sc.onerror = () => { pdfJsPromise = null; reject(new Error('Could not load lib/pdf.min.js. Refresh the page and try again.')); };
                document.head.appendChild(sc);
            });
            return pdfJsPromise;
        }
        // Mga piraso ng text bawat pahina: { s, x0, x1, y } — y = baseline mula sa itaas ng pahina
        async function readPdfTextItems(file) {
            const lib = await loadPdfJs();
            const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
            const pages = [];
            for (let p = 1; p <= doc.numPages; p++) {
                const page = await doc.getPage(p);
                const vp = page.getViewport({ scale: 1 });
                const tc = await page.getTextContent();
                const items = [];
                tc.items.forEach(it => {
                    if (!it || !it.str || !it.str.trim()) return;
                    const [x0, y] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
                    const [x1] = vp.convertToViewportPoint(it.transform[4] + (it.width || 0), it.transform[5]);
                    items.push({ s: it.str, x0: Math.min(x0, x1), x1: Math.max(x0, x1), y });
                });
                pages.push({ width: vp.width, height: vp.height, items });
            }
            return pages;
        }

        // ---- Pagbasa ng ayos ng schedule (hindi umaasa sa kung paano hinati ng PDF ang text) ----
        const PDF_LABELS = /(Opening Prayer|Closing Prayer|Aux\.?\s*Class Counselor|Chairman|Conductor|Reader|Auxiliary Classroom|Main Hall)/i;
        function pdfLabelMap(text) {
            const out = { '': '' };
            let key = '';
            String(text || '').split(new RegExp(PDF_LABELS.source, 'i')).forEach(piece => {
                if (!piece) return;
                const lab = piece.match(new RegExp('^' + PDF_LABELS.source + '$', 'i'));
                if (lab) { key = lab[1].toLowerCase().replace(/\s+/g, ' ').replace(/^aux\.? ?class counselor$/, 'aux. class counselor'); out[key] = out[key] || ''; return; }
                out[key] = ((out[key] || '') + ' ' + piece).replace(/\s+/g, ' ').trim();
            });
            return out;
        }
        function pdfCleanName(s) {
            const t = String(s || '').replace(/\s+/g, ' ').replace(/^[\s,;:/-]+|[\s,;:/-]+$/g, '').trim();
            return /^(tba|—|-|n\/a)$/i.test(t) ? '' : t;
        }
        function parseSchedulePdfPages(pages) {
            const weeks = [];
            const all = [];
            pages.forEach((pg, pi) => {
                const W = pg.width || 595.3, off = pi * 100000;
                const raw = [];
                (pg.items || []).forEach(it => {
                    const str = String(it.s || '').replace(/\s+/g, ' ').trim();
                    if (!str) return;
                    // kung pinagsama ng PDF ang oras at ang pamagat ("6:45 Song 71 …"), paghiwalayin
                    const m = str.match(/^(\d{1,2}:\d{2})\s+(.+)$/);
                    if (m && it.x0 < W * 0.09) {
                        const xm = it.x0 + (it.x1 - it.x0) * (m[1].length / str.length);
                        raw.push({ s: m[1], x0: it.x0, x1: xm, y: it.y });
                        raw.push({ s: m[2], x0: xm + 1, x1: it.x1, y: it.y });
                        return;
                    }
                    raw.push({ s: str, x0: it.x0, x1: it.x1, y: it.y });
                });
                // pagsamahin ang magkakatabing piraso sa iisang linya (para hindi mahalaga kung salita-salita o buo ang hati)
                raw.sort((a, b) => a.y - b.y || a.x0 - b.x0);
                const rows = [];
                raw.forEach(it => {
                    const r = rows.find(rr => Math.abs(rr.y - it.y) < 2.5);
                    if (r) r.items.push(it); else rows.push({ y: it.y, items: [it] });
                });
                const gapMax = W * 0.012;
                rows.forEach(r => {
                    r.items.sort((a, b) => a.x0 - b.x0);
                    let cur = null;
                    r.items.forEach(it => {
                        if (cur && it.x0 - cur.x1 <= gapMax && !/^\d{1,2}:\d{2}$/.test(cur.s)) {
                            cur.s = (cur.s + (it.x0 - cur.x1 > 0.8 && !/-$/.test(cur.s) ? ' ' : '') + it.s).replace(/\s+/g, ' ');
                            cur.x1 = Math.max(cur.x1, it.x1);
                        } else {
                            if (cur) all.push(cur);
                            cur = { s: it.s, x0: it.x0, x1: it.x1, y: r.y + off, W };
                        }
                    });
                    if (cur) all.push(cur);
                });
            });
            all.sort((a, b) => a.y - b.y || a.x0 - b.x0);
            // header/footer ng bawat pahina (pamagat, pangalan ng kongregasyon, "Printed …") — hindi bahagi ng anumang linggo
            const pageRows = all.filter(sg => /^midweek meeting schedule\b/i.test(sg.s) || /^printed\b/i.test(sg.s)).map(sg => sg.y);
            const inPageRow = sg => pageRows.some(y => Math.abs(y - sg.y) < 4);
            let cur = null;
            all.forEach(sg => {
                const h = sg.s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})\b\s*\|?\s*(.*)$/);
                if (h) {
                    const iso = `${h[1]}-${String(+h[2]).padStart(2, '0')}-${String(+h[3]).padStart(2, '0')}`;
                    cur = { thu: thursdayOfWeek(iso), dateText: `${h[1]}/${h[2]}/${h[3]}`, bible: h[4] || '', segs: [] };
                    weeks.push(cur);
                    return;
                }
                if (inPageRow(sg) || sg.s === '.') return;
                if (cur) cur.segs.push(sg);
            });
            const HEADS = [['treasures', /^treasures from god['’]?s word$/i], ['ministry', /^apply yourself to the field ministry$/i], ['living', /^living as christians$/i]];
            weeks.forEach(w => {
                const W = (w.segs[0] && w.segs[0].W) || 595.3;
                const heads = [];
                w.segs.forEach(sg => { const hh = HEADS.find(([, re]) => re.test(sg.s) && sg.x0 < W * 0.34); if (hh) heads.push({ sec: hh[0], y: sg.y }); });
                const anchors = w.segs.filter(sg => /^\d{1,2}:\d{2}$/.test(sg.s) && sg.x0 < W * 0.09).map(sg => ({ time: sg.s, y: sg.y, segs: [] }));
                w.segs.forEach(sg => {
                    if (anchors.some(a => a.y === sg.y && a.time === sg.s && sg.x0 < W * 0.09)) return;
                    if (heads.some(hd => Math.abs(hd.y - sg.y) < 4)) return; // linya ng section header (kasama ang awit at "Main Hall")
                    if (sg.y < (anchors[0] ? anchors[0].y - 30 : 0)) return; // sa itaas ng unang oras (hal. pangalan ng kongregasyon)
                    let best = null;
                    anchors.forEach(a => { if (!best || Math.abs(a.y - sg.y) < Math.abs(best.y - sg.y)) best = a; });
                    if (best && Math.abs(best.y - sg.y) <= 40) best.segs.push(sg); // malayo = ibang pahina o hindi bahagi
                });
                w.openingPrayer = ''; w.chairman = ''; w.closingPrayer = ''; w.part1 = ''; w.gems = ''; w.bibleReader = '';
                w.ministry = []; w.living = []; w.cbs = null;
                let afterCbs = false;
                anchors.forEach(a => {
                    const hd = heads.filter(x => x.y < a.y).pop();
                    const sec = hd ? hd.sec : 'open';
                    const segs = a.segs.slice().sort((p, q) => p.y - q.y || p.x0 - q.x0);
                    let title = '';
                    segs.filter(sg => sg.x0 < W * 0.34).forEach(sg => { title = title ? (/-$/.test(title) ? title + sg.s : title + ' ' + sg.s) : sg.s; });
                    title = title.replace(/\s+/g, ' ').trim();
                    const right = segs.filter(sg => sg.x0 >= W * 0.34);
                    const rightText = right.map(sg => sg.s).join(' ');
                    const mainHall = right.filter(sg => sg.x1 > W * 0.84 && !PDF_LABELS.test(sg.s)).map(sg => sg.s).join(' ');
                    const lab = pdfLabelMap(rightText);
                    if (lab['opening prayer'] !== undefined && !w.openingPrayer) w.openingPrayer = pdfCleanName(lab['opening prayer']);
                    if (lab['chairman'] !== undefined && !w.chairman) w.chairman = pdfCleanName(lab['chairman']);
                    if (lab['closing prayer'] !== undefined) w.closingPrayer = pdfCleanName(lab['closing prayer']);
                    const num = (title.match(/^(\d+)\.\s*/) || [])[1];
                    const cleanTitle = title.replace(/^\d+\.\s*/, '');
                    const names = pdfCleanName(mainHall || lab[''] || '');
                    if (/congregation bible study|pag-aaral ng kongregasyon/i.test(title)) {
                        w.cbs = { conductor: pdfCleanName(lab['conductor'] || ''), reader: pdfCleanName(lab['reader'] || '') };
                        afterCbs = true;
                        return;
                    }
                    if (sec === 'open' || /^song\b/i.test(title) || /^(review|opening comments|concluding)/i.test(title)) return;
                    if (sec === 'treasures') {
                        if (num === '1') w.part1 = names;
                        else if (num === '2') w.gems = names;
                        else if (num === '3') w.bibleReader = names;
                        return;
                    }
                    const pair = names.split(/\s*&\s*/).map(pdfCleanName);
                    if (sec === 'ministry') w.ministry.push({ num: num ? +num : null, title: cleanTitle, time: a.time, student: pair[0] || '', assistant: pair[1] || '' });
                    else if (sec === 'living' && !afterCbs) w.living.push({ num: num ? +num : null, title: cleanTitle, time: a.time, name: names });
                });
                delete w.segs;
            });
            return { weeks: weeks.filter(w => w.ministry.length || w.living.length || w.chairman || w.cbs) };
        }

        // ---- Pagtutugma ng pangalan ----
        function pdfNameTokens(s) { return normName(s).split(' ').filter(t => t && !/^(jr|sr|ii|iii|iv|ma)$/.test(t)); }
        function pdfNameScore(pdfName, cand) {
            const a = pdfNameTokens(pdfName), b = pdfNameTokens(cand);
            if (!a.length || !b.length) return 0;
            let sc = 0;
            if (a[a.length - 1] === b[b.length - 1]) sc += 3;
            const pre = (x, y) => { let i = 0; while (i < x.length && i < y.length && x[i] === y[i]) i++; return i; };
            if (a[0] === b[0]) sc += 3;
            else if (a.slice(0, -1).some(t => pre(t, b[0]) >= 3)) sc += 2;
            if (b.every(t => a.includes(t))) sc += 2;
            return sc;
        }
        function pdfNamePool(pool) {
            return pool === 'brother'
                ? brothers.filter(b => b.name).map(b => b.name)
                : people.filter(p => p.active !== false).map(p => personName(p));
        }
        function pdfSuggestions(pdfName, pool) {
            return pdfNamePool(pool).map(n => ({ n, sc: pdfNameScore(pdfName, n) })).filter(x => x.sc >= 3)
                .sort((x, y) => y.sc - x.sc || x.n.localeCompare(y.n)).slice(0, 4);
        }
        // pangalan sa PDF → { brother, person, via } ; choices = mga pinili sa preview (hindi pa naka-save)
        function pdfResolveName(pdfName, choices) {
            const key = normName(pdfName);
            const canon = (choices && choices[key]) || nameAliases[key] || pdfName;
            const nb = normalizeBrotherName(canon);
            const brother = brothers.find(b => normalizeBrotherName(b.name) === nb) || null;
            const person = findPersonByName(canon) || (brother ? findPersonByName(brother.name) : null);
            const via = (choices && choices[key]) ? 'chosen' : (nameAliases[key] && normName(nameAliases[key]) !== key ? 'alias' : '');
            return { brother, person, via, canon };
        }

        // ---- Plano ng mga pagbabago (luma → bago) ----
        function buildPdfImportPlan(parsed, choices) {
            const rows = [], unknown = {}, weekNotes = {};
            const nameOfBrother = id => (brothers.find(b => b.id === id) || {}).name || '';
            const same = (a, b) => normName(a) === normName(b);
            const note = (thu, msg) => { (weekNotes[thu] = weekNotes[thu] || []).push(msg); };
            const needUnknown = (pdfName, pool, rowIdx) => {
                const key = normName(pdfName);
                const u = unknown[key] = unknown[key] || { key, pdfName, pools: new Set(), rows: [] };
                u.pools.add(pool); u.rows.push(rowIdx);
            };
            parsed.weeks.forEach(w => {
                const thu = w.thu;
                if (isNoMeetingWeek(thu)) { note(thu, 'Marked as a no-meeting week in the app — skipped.'); return; }
                const md = meetingEditorData[getMeetingEditorKey(thu)] || {};
                const parts = md.ministryParts || [];
                const add = r => { r.thu = thu; r.idx = rows.length; rows.push(r); return r; };
                const gridRow = (type, label, pdfName, slot) => {
                    if (!pdfName) return;
                    if (!isSlotActive(thu, type)) { note(thu, `${label}: not used this week in the app — skipped.`); return; }
                    const curA = type === 'Pamumuhay' ? pamAssignmentAt(thu, slot) : assignments.find(a => a.date === thu && a.type === type);
                    const cur = curA ? nameOfBrother(curA.brotherId) : '';
                    const res = pdfResolveName(pdfName, choices);
                    const r = add({ kind: 'grid', type, slot, label, pdfName, cur, via: res.via });
                    if (!res.brother) {
                        if (res.person || res.via) { r.status = 'skip'; r.note = `${res.canon} is not in the Assignments list (Manage Selection).`; }
                        else { r.status = 'unknown'; needUnknown(pdfName, 'brother', r.idx); }
                        return;
                    }
                    r.target = { brotherId: res.brother.id, name: res.brother.name };
                    r.status = curA && curA.brotherId === res.brother.id ? 'same' : 'change';
                    const cat = getBrotherCategory(res.brother);
                    const elderOnly = (ELDER_ONLY_TYPES.includes(type) && !meetingSettings.msMayChair) || (type === 'Pamumuhay' && isElderLivingSlot(thu, slot));
                    if (r.status === 'change' && elderOnly && cat !== 'Elder') r.warn = `${res.brother.name} is ${cat} — this part is for an elder.`;
                };
                const personRow = (label, pdfName, cur, setter, opts = {}) => {
                    if (!pdfName) return;
                    const res = pdfResolveName(pdfName, choices);
                    const r = add({ kind: 'person', label, pdfName, cur, via: res.via, setter });
                    if (!res.person) { r.status = 'unknown'; needUnknown(pdfName, 'person', r.idx); return; }
                    r.target = { personId: res.person.id, name: personName(res.person) };
                    r.status = same(cur, r.target.name) ? 'same' : 'change';
                    if (r.status === 'change' && opts.brotherOnly && res.person.gender && res.person.gender !== 'Brother') r.warn = `${r.target.name} is a sister — this part is for a brother.`;
                    if (r.status === 'change' && opts.gender && res.person.gender && opts.gender !== res.person.gender) r.warn = `Assistant should be a ${opts.gender.toLowerCase()} like the student.`;
                    return r;
                };
                gridRow('OCLM Chairman', 'Chairman', w.chairman);
                gridRow('Opening Prayer', 'Opening Prayer', w.openingPrayer);
                gridRow('10 mins talk', '1. 10-min talk', w.part1);
                gridRow('Espiritual na Hiyas', '2. Spiritual Gems', w.gems);
                personRow('3. Bible Reading', w.bibleReader, md.bibleReadingName || '', { t: 'bible' }, { brotherOnly: true });
                if (w.ministry.length && !parts.length) note(thu, 'Apply Yourself parts are not in the app yet for this week — open the Schedule Editor first, then import again.');
                else if (w.ministry.length !== parts.length) note(thu, `Apply Yourself: the file has ${w.ministry.length} part(s), the app has ${parts.length} — matched in order.`);
                w.ministry.forEach((m, i) => {
                    const part = parts[i];
                    if (!part) return;
                    const kind = getPartKind(part);
                    const no = m.num || (4 + i);
                    if (kind === 'chairman') return; // pahayag ng chairman — walang estudyante
                    const K = STUDENT_KINDS[kind] || STUDENT_KINDS.unknown;
                    const sr = personRow(`${no}. ${titleText(part.title) || m.title}`, m.student, part.name || '', { t: 'ministry', i, role: 'student' }, { brotherOnly: K.brotherOnly && kind !== 'discussion' });
                    if (K.assistant && kind !== 'discussion') {
                        const stuGender = sr && sr.target ? (getPerson(sr.target.personId) || {}).gender : (getPerson(part.studentId) || findPersonByName(part.name) || {}).gender;
                        personRow(`${no}. ${titleText(part.title) || m.title} — assistant`, m.assistant, part.assistant || '', { t: 'ministry', i, role: 'assistant' }, { gender: stuGender });
                    }
                });
                w.living.forEach((lv, k) => {
                    const t = md['pamumuhayTitle' + k] || lv.title;
                    gridRow('Pamumuhay', `${lv.num || ''}${lv.num ? '. ' : ''}${titleText(t) || 'Living as Christians'}${isLocalNeedsSlot(thu, k) ? ' (Local Needs)' : ''}`, lv.name, k);
                });
                if (w.cbs) { gridRow('CBS', 'CBS Conductor', w.cbs.conductor); gridRow('CBS Reader', 'CBS Reader', w.cbs.reader); }
                gridRow('Closing prayer', 'Closing Prayer', w.closingPrayer);
            });
            return { rows, unknown, weekNotes };
        }

        let pdfImportState = null;
        async function handleSchedulePdfImport(event) {
            const file = event.target.files[0];
            event.target.value = '';
            if (!file) return;
            try {
                loadMeetingEditorData();
                const pages = await readPdfTextItems(file);
                const parsed = parseSchedulePdfPages(pages);
                if (!parsed.weeks.length) { alert('No weeks were found in this PDF.\n\nIt should be a Midweek Meeting Schedule with week dates like "2026/12/07 | EZEKIEL 3-4".'); return; }
                const st = { fileName: file.name, parsed, choices: {}, unchecked: new Set(), nameList: [] };
                // mga pangalang wala sa roster (nakapirmi habang bukas ang preview);
                // may mungkahi agad kapag malinaw ang katugma (hal. "Carl Earvin Yu" → "Carl Yu"), pero ipinapakita para makumpirma
                const first = buildPdfImportPlan(parsed, {});
                Object.values(first.unknown).forEach(u => {
                    const pool = u.pools.has('brother') ? 'brother' : 'person';
                    st.nameList.push({ key: u.key, pdfName: u.pdfName, pool });
                    const sg = pdfSuggestions(u.pdfName, pool);
                    if (sg.length && sg[0].sc >= 5 && (!sg[1] || sg[1].sc < sg[0].sc)) st.choices[u.key] = sg[0].n;
                });
                pdfImportState = st;
                renderPdfImportPreview();
                document.getElementById('pdfImportModal').classList.remove('hidden');
                document.body.classList.add('modal-open');
            } catch (e) {
                alert('Error reading the PDF: ' + (e && e.message ? e.message : e));
            }
        }
        function setPdfNameChoice(key, value) {
            if (!pdfImportState) return;
            if (value) pdfImportState.choices[key] = value; else delete pdfImportState.choices[key];
            renderPdfImportPreview();
        }
        function togglePdfImportRow(idx, on) {
            if (!pdfImportState) return;
            if (on) pdfImportState.unchecked.delete(idx); else pdfImportState.unchecked.add(idx);
            const btn = document.getElementById('pdfImportApplyBtn');
            if (btn) btn.textContent = `✅ Apply ${pdfImportCheckedCount()} change(s)`;
        }
        function pdfImportCheckedCount() {
            const st = pdfImportState; if (!st) return 0;
            return buildPdfImportPlan(st.parsed, st.choices).rows.filter(r => r.status === 'change' && !st.unchecked.has(r.idx)).length;
        }
        function renderPdfImportPreview() {
            const st = pdfImportState; if (!st) return;
            const plan = buildPdfImportPlan(st.parsed, st.choices);
            st.lastPlan = plan;
            const c = document.getElementById('pdfImportContent');
            const sm = document.getElementById('pdfImportSummary');
            const changes = plan.rows.filter(r => r.status === 'change');
            const sameN = plan.rows.filter(r => r.status === 'same').length;
            const unk = Object.values(plan.unknown);
            const unresolved = st.nameList.filter(nr => !st.choices[nr.key]).length;
            const weeks = st.parsed.weeks;
            if (sm) sm.textContent = `${st.fileName} · ${weeks.length} week(s): ${weeks.map(w => shortDate(w.thu)).join(', ')} · ${changes.length} change(s) · ${sameN} already match` + (unresolved ? ` · ${unresolved} name(s) to choose` : '');
            let h = '';
            // mga pangalang wala sa roster
            const nameRows = st.nameList.map(nr => ({ ...nr, chosen: st.choices[nr.key] || '' }));
            if (nameRows.length) {
                h += `<div class="pdi-names"><div class="pdi-h">Names not in the roster — choose who they are (the app will remember)</div>`;
                nameRows.forEach(nr => {
                    const sg = pdfSuggestions(nr.pdfName, nr.pool).map(x => x.n);
                    const rest = pdfNamePool(nr.pool).filter(n => !sg.includes(n)).sort((a, b) => a.localeCompare(b));
                    const opt = n => `<option value="${escHtml(n)}" ${n === nr.chosen ? 'selected' : ''}>${escHtml(n)}</option>`;
                    h += `<div class="pdi-name-row"><span class="pdi-pdfname">“${escHtml(nr.pdfName)}”</span><span class="pdi-arrow">→</span>
                        <select onchange="setPdfNameChoice('${escHtml(nr.key)}', this.value)">
                            <option value="">— choose (or skip) —</option>
                            ${sg.length ? `<optgroup label="Closest match">${sg.map(opt).join('')}</optgroup>` : ''}
                            <optgroup label="${nr.pool === 'brother' ? 'Brothers in the Assignments list' : 'Everyone in the roster'}">${rest.map(opt).join('')}</optgroup>
                        </select>${nr.chosen ? '' : '<span class="pdi-muted">not applied until chosen</span>'}</div>`;
                });
                h += `</div>`;
            }
            if (!changes.length && !plan.rows.some(r => r.status === 'unknown' || r.status === 'skip') && !Object.keys(plan.weekNotes).length) {
                h += `<div class="stu-empty">Everything in this file already matches the app. Nothing to change.</div>`;
            }
            weeks.forEach(w => {
                const rs = plan.rows.filter(r => r.thu === w.thu);
                const show = rs.filter(r => r.status !== 'same');
                const notes = plan.weekNotes[w.thu] || [];
                if (!show.length && !notes.length) { if (rs.length) h += `<div class="pdi-week"><div class="pdi-wk">${escHtml(weekRangeLabel(w.thu))}</div><div class="pdi-muted pdi-pad">✓ All ${rs.length} names already match.</div></div>`; return; }
                h += `<div class="pdi-week"><div class="pdi-wk">${escHtml(weekRangeLabel(w.thu))}</div>`;
                notes.forEach(n => { h += `<div class="pdi-note">⚠ ${escHtml(n)}</div>`; });
                show.forEach(r => {
                    const on = r.status === 'change' && !st.unchecked.has(r.idx);
                    const box = r.status === 'change' ? `<input type="checkbox" ${on ? 'checked' : ''} onchange="togglePdfImportRow(${r.idx}, this.checked)">` : '<span class="pdi-nobox"></span>';
                    const to = r.status === 'change' ? `<b>${escHtml(r.target.name)}</b>${r.via ? ` <span class="pdi-muted">(file: ${escHtml(r.pdfName)})</span>` : ''}`
                        : r.status === 'unknown' ? `<span class="pdi-warn">“${escHtml(r.pdfName)}” — choose above</span>`
                        : `<span class="pdi-muted">${escHtml(r.note || 'skipped')}</span>`;
                    h += `<label class="pdi-row">${box}<span class="pdi-part">${escHtml(r.label)}</span>
                        <span class="pdi-from">${r.cur ? escHtml(r.cur) : '<span class="pdi-muted">—</span>'}</span><span class="pdi-arrow">→</span>
                        <span class="pdi-to">${to}${r.warn ? `<div class="pdi-warn">⚠ ${escHtml(r.warn)}</div>` : ''}</span></label>`;
                });
                if (rs.length - show.length) h += `<div class="pdi-muted pdi-pad">+ ${rs.length - show.length} name(s) already match</div>`;
                h += `</div>`;
            });
            if (c) c.innerHTML = h;
            const btn = document.getElementById('pdfImportApplyBtn');
            const n = changes.filter(r => !st.unchecked.has(r.idx)).length;
            if (btn) { btn.textContent = `✅ Apply ${n} change(s)`; btn.disabled = n === 0; }
        }
        function closePdfImportModal() {
            document.getElementById('pdfImportModal').classList.add('hidden');
            document.body.classList.remove('modal-open');
            pdfImportState = null;
        }
        function applyPdfImport() {
            const st = pdfImportState; if (!st) return;
            const plan = buildPdfImportPlan(st.parsed, st.choices);
            const todo = plan.rows.filter(r => r.status === 'change' && !st.unchecked.has(r.idx));
            if (!todo.length) { alert('Nothing to change.'); return; }
            pushAssignmentUndoState(true);
            todo.forEach(r => {
                if (r.kind === 'grid') {
                    if (r.type === 'Pamumuhay') {
                        const old = pamAssignmentAt(r.thu, r.slot);
                        if (old) assignments = assignments.filter(a => a !== old);
                        assignments.push({ id: `assignment-${Date.now()}-${Math.random()}`, date: r.thu, type: r.type, brotherId: r.target.brotherId, slot: r.slot });
                    } else {
                        assignments = assignments.filter(a => !(a.date === r.thu && a.type === r.type));
                        assignments.push({ id: `assignment-${Date.now()}-${Math.random()}`, date: r.thu, type: r.type, brotherId: r.target.brotherId });
                    }
                    return;
                }
                const md = getWeekData(r.thu);
                const p = getPerson(r.target.personId);
                if (!p) return;
                if (r.setter.t === 'bible') { md.bibleReadingId = p.id; md.bibleReadingName = personName(p); return; }
                const part = (md.ministryParts || [])[r.setter.i];
                if (!part) return;
                if (r.setter.role === 'assistant') { part.assistantId = p.id; part.assistant = personName(p); }
                else { part.studentId = p.id; part.name = personName(p); }
            });
            // tandaan ang mga pinili para sa susunod na import
            let remembered = 0;
            Object.entries(st.choices).forEach(([key, canon]) => { if (canon && nameAliases[key] !== canon) { nameAliases[key] = canon; remembered++; } });
            saveNameAliases();
            saveData();
            saveMeetingEditorData();
            closePdfImportModal();
            render();
            alert(`Updated ${todo.length} name(s) from the PDF.` + (remembered ? `\nRemembered ${remembered} name match(es) for next time.` : '') +
                `\n\nYou can undo with ↩ Undo Last (Assignments tab). Export the S-140 again if you share it.`);
        }

        function closeWorkbookModal() {
            document.getElementById('workbookModal').classList.add('hidden');
            document.body.classList.remove('modal-open');
        }

        // ==================== STUDENTS (Hakbang 2) ====================
        // Roster ng lahat ng kapatid (mula sa Masterlist) + pagbibigay ng student parts.
        // Ang student assignments ay naka-save sa meetingEditorData (iisang source of truth
        // kasama ng Schedule Editor). Ang history ay kinukuwenta mula roon, hindi hiwalay na kopya.

        const STUDENT_KINDS = {
            bible:       { label: 'Bible Reading', short: 'Bible Reading', brotherOnly: true,  assistant: false, student: true },
            initial:     { label: 'Starting a Conversation', short: 'Starting a Conversation', brotherOnly: false, assistant: true, student: true },
            returnVisit: { label: 'Following Up', short: 'Following Up', brotherOnly: false, assistant: true, student: true },
            study:       { label: 'Making Disciples', short: 'Making Disciples', brotherOnly: false, assistant: true, student: true },
            explainTalk: { label: 'Explaining Your Beliefs (Talk)', short: 'Explaining Beliefs (Talk)', brotherOnly: true, assistant: false, student: true },
            explainDemo: { label: 'Explaining Your Beliefs (Demonstration)', short: 'Explaining Beliefs (Demo)', brotherOnly: false, assistant: true, student: true },
            talk:        { label: 'Talk', short: 'Talk', brotherOnly: true, assistant: false, student: true },
            discussion:  { label: 'Discussion (Elder/MS — not a student part)', short: 'Discussion', brotherOnly: true, assistant: false, student: false },
            chairman:    { label: "Chairman's talk (no student, no S-89)", short: "Chairman's talk", brotherOnly: true, assistant: false, student: false },
            unknown:     { label: '⚠ Unrecognized — choose the part type', short: '?', brotherOnly: false, assistant: true, student: true }
        };
        const MINISTRY_KIND_OPTIONS = ['initial', 'returnVisit', 'study', 'explainDemo', 'explainTalk', 'talk', 'discussion', 'chairman', 'unknown'];
        const PERSON_ATAS = ['Elder', 'MS', 'Publisher', 'UB-Publisher', 'Bible Student'];
        // v74: "Bible Student" = naka-enroll sa pulong pero hindi pa mamamahayag (S-38 ¶1). Puwede sa mga bahagi ng estudyante,
        // pero hindi ginagawang "Brother" sa Assignments grid (hal. CBS Reader).
        const HISTORY_WINDOW_WEEKS = 26; // ~6 buwan para sa "pag-uulit" na bilang

        let studentSettings = { includeElders: false };
        let rosterFilter = { search: '', missingGenderOnly: false };
        // v75: pag-sort ng roster — default ay alphabetical ayon sa first name; naaalala ang pinili
        const ROSTER_SORTS = { first: 'First name', last: 'Last name', role: 'Role', gender: 'Brother/Sister' };
        let rosterSort = (() => {
            try {
                const s = JSON.parse(localStorage.getItem('nc_rosterSort') || 'null');
                if (s && ROSTER_SORTS[s.key]) return { key: s.key, dir: s.dir === 'desc' ? 'desc' : 'asc' };
            } catch (e) { /* ignore */ }
            return { key: 'first', dir: 'asc' };
        })();
        function saveRosterSort() { localStorage.setItem('nc_rosterSort', JSON.stringify(rosterSort)); }
        // pindot sa column header: parehong column → baligtarin (A→Z / Z→A); ibang column → A→Z
        function setRosterSort(key) {
            if (!ROSTER_SORTS[key]) return;
            rosterSort = rosterSort.key === key ? { key, dir: rosterSort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' };
            saveRosterSort();
            renderStudentsView();
        }
        function setRosterSortKey(key) {
            if (!ROSTER_SORTS[key]) return;
            rosterSort = { key, dir: rosterSort.dir };
            saveRosterSort();
            renderStudentsView();
        }
        function toggleRosterSortDir() {
            rosterSort = { key: rosterSort.key, dir: rosterSort.dir === 'asc' ? 'desc' : 'asc' };
            saveRosterSort();
            renderStudentsView();
        }
        function rosterCompare(a, b) {
            const cmp = (x, y) => String(x || '').localeCompare(String(y || ''), 'en', { sensitivity: 'base' });
            const byFirst = cmp(a.first, b.first) || cmp(a.last, b.last);
            const byLast = cmp(a.last, b.last) || cmp(a.first, b.first);
            const gOrder = g => (g === 'Brother' ? 0 : g === 'Sister' ? 1 : 2);
            let r;
            if (rosterSort.key === 'last') r = byLast;
            else if (rosterSort.key === 'role') r = (PERSON_ATAS.indexOf(a.atas) - PERSON_ATAS.indexOf(b.atas)) || byFirst;
            else if (rosterSort.key === 'gender') r = (gOrder(a.gender) - gOrder(b.gender)) || byFirst;
            else r = byFirst;
            return rosterSort.dir === 'desc' ? -r : r;
        }
        function sortedRoster(list) { return [...list].sort(rosterCompare); }
        let rosterOpen = false;

        function saveStudentSettings() { localStorage.setItem('nc_studentSettings', JSON.stringify(studentSettings)); syncMarkDirty(); }
        function loadStudentSettings() {
            try { const s = JSON.parse(localStorage.getItem('nc_studentSettings') || '{}'); studentSettings = { ...studentSettings, ...s }; } catch (e) {}
        }

        function escHtml(s) {
            return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
        }
        function normName(s) { return (s || '').toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim(); }
        function personName(p) { return p ? `${p.first} ${p.last}`.trim() : ''; }
        function personLabel(p) { return p ? `${p.first} ${p.last}`.trim() : ''; } // v21: first name basis
        function getPerson(id) { return people.find(p => p.id === id) || null; }
        function findPersonByName(name) {
            const n = normName(name);
            if (!n) return null;
            return people.find(p => normName(`${p.first} ${p.last}`) === n || normName(`${p.last} ${p.first}`) === n) || null;
        }
        function normGender(v) {
            const s = (v || '').toString().trim().toLowerCase();
            if (!s) return '';
            if (/^(b|brother|lalaki|male|m)$/.test(s) || s.startsWith('bro')) return 'Brother';
            if (/^(s|sister|babae|female|f)$/.test(s) || s.startsWith('sis')) return 'Sister';
            return '';
        }

        // --- Uri ng bahagi mula sa pamagat (at sa unang salita ng paliwanag sa workbook) ---
        // v57: "Pahayag ng chairman" — bahagi ng chairman kahit "Paggawa ng mga Alagad" ang pamagat (hal. Ene 25-31, Peb 22-28)
        function isChairmanTalkText(detail) { return /^\s*(\(\s*\d+\s*min\.?\s*\)\s*)?pahayag ng chairman/i.test(detail || ''); }
        // Mga bahaging elder/MS/chairman ang gumaganap — walang estudyante, walang S-89, walang context
        function isLeaderKind(kind) { return kind === 'discussion' || kind === 'chairman'; }
        function detectPartKind(title, note) {
            const t = (title || '').toLowerCase();
            const n = (note || '').toLowerCase().replace(/^\s*\(\s*\d+\s*min\.?\s*\)\s*/, '').trim();
            if (n.startsWith('pahayag ng chairman')) return 'chairman';
            if (/ano ang sasabihin mo/.test(t) || n.startsWith('pagtalakay')) return 'discussion';
            if (/pagpapasimula/.test(t)) return 'initial';
            if (/pakikipag-usap muli|pagdalaw-muli/.test(t)) return 'returnVisit';
            if (/paggawa ng mga alagad/.test(t)) return 'study';
            if (/ipaliwanag ang paniniwala/.test(t)) {
                if (n.startsWith('pahayag')) return 'explainTalk';
                if (n.startsWith('pagtatanghal')) return 'explainDemo';
                return 'unknown';
            }
            if (/\bpahayag\b/.test(t)) return 'talk';
            return 'unknown';
        }
        function getPartKind(part) {
            if (part && part.kind && STUDENT_KINDS[part.kind]) return part.kind;
            return detectPartKind(part?.title, '');
        }

        // --- History: lahat ng student parts mula sa meetingEditorData ---
        function buildStudentHistory() {
            const hist = {};
            const add = (pid, date, kind, role, partner) => {
                if (!pid) return;
                (hist[pid] = hist[pid] || []).push({ date, kind, role, partner: partner || '' });
            };
            Object.keys(meetingEditorData).forEach(key => {
                const m = key.match(/^week_(\d{4}-\d{2}-\d{2})$/);
                if (!m) return;
                const date = m[1];
                const md = meetingEditorData[key] || {};
                if (WEEK_TYPES[md.weekType]?.noMeeting) return; // walang pulong: hindi bilang sa history
                add(md.bibleReadingId || findPersonByName(md.bibleReadingName)?.id, date, 'bible', 'Estudyante');
                (md.ministryParts || []).forEach(part => {
                    const kind = getPartKind(part);
                    if (isLeaderKind(kind)) return;
                    const sid = part.studentId || findPersonByName(part.name)?.id || '';
                    const aid = STUDENT_KINDS[kind]?.assistant ? (part.assistantId || findPersonByName(part.assistant)?.id || '') : '';
                    add(sid, date, kind, 'Estudyante', aid);
                    if (STUDENT_KINDS[kind]?.assistant) add(aid, date, kind, 'Assistant', sid);
                });
            });
            Object.values(hist).forEach(a => a.sort((x, y) => y.date.localeCompare(x.date)));
            return hist;
        }
        function weeksBetween(a, b) {
            return Math.round(Math.abs(new Date(b + 'T12:00:00+08:00') - new Date(a + 'T12:00:00+08:00')) / (7 * 86400000));
        }
        function shortDate(d) {
            return new Date(dispISO(d) + 'T12:00:00+08:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        }
        // Buod ng isang tao kaugnay ng isang petsa (target)
        // v83: "wala pang bahagi" = walang kahit anong bahagi bago ang linggong ito (Students tab O Assignments tab) at walang nakatakda pagkatapos
        const NO_PART_BONUS = { bible: 150, student: 60, assistant: 110 };
        function hasNoPartYet(p, s, thursday) {
            if (s.prior.length || s.future.length) return false;
            return !gridPartsOfPerson(p).some(a => a.date !== thursday);
        }
        function personStats(hist, pid, target) {
            const all = hist[pid] || [];
            const prior = all.filter(e => e.date < target);
            const future = all.filter(e => e.date > target);
            const lastStudent = prior.find(e => e.role === 'Estudyante') || null;
            const lastAssist = prior.find(e => e.role === 'Assistant') || null;
            const lastAny = prior[0] || null;
            return { all, prior, future, lastStudent, lastAssist, lastAny };
        }
        function describeLast(e, target) {
            if (!e) return 'no parts yet';
            const w = weeksBetween(e.date, target);
            return `last: ${STUDENT_KINDS[e.kind]?.short || e.kind} (${roleLabel(e.role)}), ${w === 0 ? 'this week' : w + (w === 1 ? ' wk ago' : ' wks ago')}`;
        }

        // --- Sino ang may bahagi na sa linggong ito (para sa conflict check) ---
        function getWeekUsage(thursday) {
            const md = meetingEditorData[getMeetingEditorKey(thursday)] || {};
            const used = {}; // pid -> [slot labels]
            const mark = (pid, label) => { if (pid) (used[pid] = used[pid] || []).push(label); };
            mark(md.bibleReadingId || findPersonByName(md.bibleReadingName)?.id, 'Bible Reading');
            (md.ministryParts || []).forEach((part, i) => {
                const no = (part.title || '').match(/^(\d+)\./)?.[1] || (4 + i);
                mark(part.studentId || findPersonByName(part.name)?.id, `#${no}`);
                mark(part.assistantId || findPersonByName(part.assistant)?.id, `#${no} assistant`);
            });
            // Mga atas sa Assignments grid (brother parts) sa parehong Huwebes
            assignments.filter(a => a.date === thursday).forEach(a => {
                const b = brothers.find(x => x.id === a.brotherId);
                const p = b ? findPersonByName(b.name) : null;
                if (p) mark(p.id, a.type);
            });
            return used;
        }

        // --- Sino ang puwede sa isang slot ---
        function isEligibleForKind(p, kind) {
            if (!p || p.active === false || !p.gender) return false;
            const k = STUDENT_KINDS[kind] || STUDENT_KINDS.unknown;
            if (kind === 'discussion') return p.atas === 'Elder' || p.atas === 'MS';
            if (k.brotherOnly && p.gender !== 'Brother') return false;
            if (p.atas === 'Elder' && !studentSettings.includeElders) return false;
            return true;
        }

        // v41: fairness para sa student/partner — spacing ng papel, RP distribution, iba-ibang partner
        const ROLE_GAP_WEEKS = 6;               // v58: student vs partner: iwasan kung < 6 linggo ang pagitan (bago O pagkatapos)
        const ROLE_GAP_STEP = 45;               // bawat linggong mas malapit, dagdag na parusa
        // v58: pinakamalapit na bahagi niya sa kabilang papel — bago o pagkatapos ng linggong ito
        function nearestRoleGap(hist, pid, thursday, role) {
            let best = null;
            (hist[pid] || []).forEach(e => {
                if (e.role !== role || e.date === thursday) return;
                const w = weeksBetween(e.date, thursday);
                if (!best || w < best.w) best = { w, e };
            });
            return best;
        }
        function roleGapNote(g, thursday, what) {
            return `${what} ${g.w === 1 ? '1 wk' : g.w + ' wks'} ${g.e.date < thursday ? 'before' : 'after'} — spacing student vs partner`;
        }
        function brotherPairTarget() { const n = parseInt(meetingSettings.brotherPairs, 10); return isNaN(n) ? 2 : Math.max(0, n); }
        function isPairKind(kind) { return !isLeaderKind(kind) && kind !== 'unknown' && !!STUDENT_KINDS[kind]?.assistant; }
        const PARTNER_REPEAT_PENALTY = 110;     // bawat dating pagiging magkapartner
        const PARTNER_REPEAT_RECENT_WEEKS = 8;  // "kamakailan" kung loob nito
        const PARTNER_REPEAT_RECENT_BONUS = 60; // dagdag na parusa kung kamakailan lang sila nag-partner
        const RP_PAIR_PENALTY = 130;            // RP + RP na partner

        // Ranked candidates para sa Estudyante
        // v13: (1) lahat ay dapat maging Estudyante — inuuna ang madalas na Assistant pero bihirang Estudyante;
        //      (2) iba-ibang uri ng bahagi — inuuna ang hindi pa nila nagagawa bilang Estudyante;
        //      (3) walang bahagi (Estudyante, Assistant, o atas sa Assignments tab) sa katabing pulong.
        function rankStudentCandidates(thursday, kind, currentId) {
            const hist = buildStudentHistory();
            const used = getWeekUsage(thursday);
            const ctx = studentAdjacencyContext(thursday);
            const list = people.filter(p => isEligibleForKind(p, kind) || p.id === currentId).map(p => {
                const s = personStats(hist, p.id, thursday);
                let score = 0;
                const notes = [];
                if (kind === 'discussion') {
                    score += s.lastAny ? Math.min(weeksBetween(s.lastAny.date, thursday), HISTORY_WINDOW_WEEKS) * 3 : 60;
                } else if (kind === 'bible') {
                    // v46: Bible reading — unahin ang mga Publisher/Brother (kasama ang reader sa CBS); MS sa huli ng bawat ikot.
                    // Round-robin: mas kaunting dating Bible reading = mas una; sa loob ng parehong bilang, non-MS muna (step 200 > gap 100
                    // kaya natatapos muna ang LAHAT ng non-MS sa isang ikot bago pumasok ang MS). Nananatili sa huli ang conflict/adjacency.
                    const bibleCount = s.all.filter(e => e.date !== thursday && e.kind === 'bible' && e.role === 'Estudyante').length;
                    const isMS = p.atas === 'MS';
                    score += 1000 - bibleCount * 200 - (isMS ? 100 : 0);
                    notes.push(isMS ? 'MS — after publishers/brothers' : 'publisher/brother — priority for Bible reading');
                    if (bibleCount) notes.push(`read the Bible ${bibleCount}× already`);
                    if (hasNoPartYet(p, s, thursday)) { score += NO_PART_BONUS.bible; notes.unshift('no part yet — first priority'); }
                    const ra = nearestRoleGap(hist, p.id, thursday, 'Assistant');
                    if (ra && ra.w < ROLE_GAP_WEEKS) { score -= (ROLE_GAP_WEEKS - ra.w) * ROLE_GAP_STEP; notes.push(roleGapNote(ra, thursday, 'assistant')); }
                } else {
                    const mine = s.all.filter(e => e.date !== thursday);
                    const asStu = mine.filter(e => e.role === 'Estudyante');
                    const asAsst = mine.filter(e => e.role === 'Assistant').length;
                    if (!s.lastStudent) score += 100;
                    else score += Math.min(weeksBetween(s.lastStudent.date, thursday), HISTORY_WINDOW_WEEKS) * 3;
                    if (hasNoPartYet(p, s, thursday)) { score += NO_PART_BONUS.student; notes.unshift('no part yet — first priority'); }
                    if (asAsst > asStu.length) {
                        score += Math.min(30, 10 * (asAsst - asStu.length));
                        notes.push(`assistant ${asAsst}×, student ${asStu.length}×`);
                    }
                    const sameKind = asStu.filter(e => e.kind === kind).length;
                    if (sameKind) { score -= 35 * sameKind; notes.push(`did ${STUDENT_KINDS[kind]?.short || kind} ${sameKind}× already`); }
                    else if (asStu.length) { score += 25; notes.push('new part type for them'); }
                    // v58: huwag masyadong malapit ang student part sa pagiging partner niya (bago o pagkatapos)
                    const ra = nearestRoleGap(hist, p.id, thursday, 'Assistant');
                    if (ra && ra.w < ROLE_GAP_WEEKS) { score -= (ROLE_GAP_WEEKS - ra.w) * ROLE_GAP_STEP; notes.push(roleGapNote(ra, thursday, 'assistant')); }
                }
                if (s.future.length) { score -= 40; notes.push(`already assigned on ${shortDate(s.future[s.future.length - 1].date)}`); }
                const adj = adjacentPartNote(p, thursday, hist, ctx);
                if (adj) { score -= 300; notes.unshift(`⚠ ${adj}`); }
                let conflict = (used[p.id] || []).length > 0 && p.id !== currentId;
                if (conflict) { score -= 1000; notes.unshift(`⚠ already has a part this week (${used[p.id].join(', ')})`); }
                const aw = personAwayOn(p, thursday); // v81
                if (aw) { notes.unshift(`🚫 ${awayText(aw)}`); if (p.id !== currentId) { score -= 2000; conflict = true; } }
                return { p, score, info: describeLast(s.lastStudent || s.lastAny, thursday), notes, conflict };
            });
            list.sort((a, b) => b.score - a.score || studentTieBreak(a.p, b.p));
            return list;
        }

        // Ranked candidates para sa Assistant (kapareho ng kasarian ng estudyante)
        // v13: iwasan ang dating magkapartner; itabi ang hindi pa nagiging Estudyante para sa student part;
        //      walang bahagi sa katabing pulong. Bilang bahagi pa rin ang pagiging Assistant.
        function rankAssistantCandidates(thursday, student, currentId) {
            if (!student) return [];
            const hist = buildStudentHistory();
            const used = getWeekUsage(thursday);
            const ctx = studentAdjacencyContext(thursday);
            const list = people.filter(p => (p.id !== student.id && p.active !== false && p.gender === student.gender &&
                    (p.atas !== 'Elder' || studentSettings.includeElders)) || p.id === currentId).map(p => {
                const s = personStats(hist, p.id, thursday);
                let score = 0;
                const notes = [];
                score += s.lastAny ? Math.min(weeksBetween(s.lastAny.date, thursday), HISTORY_WINDOW_WEEKS) * 2 : 50;
                const paired = (hist[p.id] || []).filter(e => e.partner === student.id && e.date !== thursday);
                if (paired.length) {
                    score -= PARTNER_REPEAT_PENALTY * paired.length;
                    const lastPair = paired.map(e => e.date).sort().reverse()[0];
                    if (weeksBetween(lastPair, thursday) < PARTNER_REPEAT_RECENT_WEEKS) score -= PARTNER_REPEAT_RECENT_BONUS;
                    notes.unshift(`⚠ partnered with ${student.first} before (${paired.map(e => shortDate(e.date)).join(', ')})`);
                }
                // v41: iwasang laging RP+RP — ipares ang RP sa hindi-RP para masanay sila
                if (student.pioneer && p.pioneer) { score -= RP_PAIR_PENALTY; notes.unshift('⚠ both RP — pair an RP with a non-RP'); }
                // v58: huwag masyadong malapit ang pagiging partner sa student part niya (bago o pagkatapos)
                const rs = nearestRoleGap(hist, p.id, thursday, 'Estudyante');
                if (rs && rs.w < ROLE_GAP_WEEKS) { score -= (ROLE_GAP_WEEKS - rs.w) * ROLE_GAP_STEP; notes.push(roleGapNote(rs, thursday, 'student part')); }
                // v83: ang wala pang KAHIT ANONG bahagi ay inuuna (kahit assistant man lang); ang naging assistant na pero hindi pa estudyante ay itinatabi pa rin sa student part
                if (hasNoPartYet(p, s, thursday)) { score += NO_PART_BONUS.assistant; notes.unshift('no part yet — first priority'); }
                else if (!(hist[p.id] || []).some(e => e.role === 'Estudyante' && e.date !== thursday)) { score -= 25; notes.push('not a student yet'); }
                if (s.future.length) { score -= 40; notes.push(`already assigned on ${shortDate(s.future[s.future.length - 1].date)}`); }
                const adj = adjacentPartNote(p, thursday, hist, ctx);
                if (adj) { score -= 300; notes.unshift(`⚠ ${adj}`); }
                let conflict = (used[p.id] || []).length > 0 && p.id !== currentId;
                if (conflict) { score -= 1000; notes.unshift(`⚠ already has a part this week (${used[p.id].join(', ')})`); }
                const aw = personAwayOn(p, thursday); // v81
                if (aw) { notes.unshift(`🚫 ${awayText(aw)}`); if (p.id !== currentId) { score -= 2000; conflict = true; } }
                return { p, score, info: describeLast(s.lastAny, thursday), notes, conflict };
            });
            list.sort((a, b) => b.score - a.score || studentTieBreak(a.p, b.p));
            return list;
        }

        function candidateOptions(ranked, currentId, placeholder) {
            let html = `<option value="">${escHtml(placeholder)}</option>`;
            ranked.forEach((c, idx) => {
                const star = !c.conflict && idx < 3 ? '★ ' : '';
                const extra = c.notes.length ? ' · ' + c.notes.join(' · ') : '';
                // v20: (RP) = Regular Pioneer, para makita agad sa dropdown
                html += `<option value="${escHtml(c.p.id)}" ${c.p.id === currentId ? 'selected' : ''}>${star}${escHtml(personLabel(c.p))}${c.p.pioneer ? ' (RP)' : ''}${c.p.atas === 'Bible Student' ? ' (Study)' : ''} — ${escHtml(c.info + extra)}</option>`;
            });
            return html;
        }

        // --- Mga aksyon ---
        function getWeekData(thursday) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(thursday || '')) return {}; // v11: huwag mag-save ng di-wastong petsa
            const key = getMeetingEditorKey(thursday);
            if (!meetingEditorData[key]) meetingEditorData[key] = {};
            return meetingEditorData[key];
        }
        function assignStudent(thursday, slot, personId) {
            const md = getWeekData(thursday);
            const p = getPerson(personId);
            if (slot === 'bible') {
                md.bibleReadingId = p ? p.id : '';
                md.bibleReadingName = p ? personName(p) : '';
            } else {
                const part = (md.ministryParts || [])[slot];
                if (!part) return;
                part.studentId = p ? p.id : '';
                part.name = p ? personName(p) : '';
                // kapag nagbago ang kasarian ng estudyante, alisin ang hindi tugmang assistant
                const asst = getPerson(part.assistantId) || findPersonByName(part.assistant);
                if (asst && p && asst.gender !== p.gender) { part.assistantId = ''; part.assistant = ''; }
                if (!STUDENT_KINDS[getPartKind(part)]?.assistant) { part.assistantId = ''; part.assistant = ''; }
            }
            saveMeetingEditorData();
            renderStudentsView();
        }
        function assignAssistant(thursday, index, personId) {
            const md = getWeekData(thursday);
            const part = (md.ministryParts || [])[index];
            if (!part) return;
            const p = getPerson(personId);
            part.assistantId = p ? p.id : '';
            part.assistant = p ? personName(p) : '';
            saveMeetingEditorData();
            renderStudentsView();
        }
        function setPartKind(thursday, index, kind) {
            const md = getWeekData(thursday);
            const part = (md.ministryParts || [])[index];
            if (!part || !STUDENT_KINDS[kind]) return;
            part.kind = kind;
            part.kindManual = true; // v57: pinili mismo ng user — hindi na gagalawin ng auto-detection
            const k = STUDENT_KINDS[kind];
            const stu = getPerson(part.studentId) || findPersonByName(part.name);
            const cleared = [];
            const genderOk = !k.brotherOnly || (stu && stu.gender === 'Brother');
            const discOk = kind !== 'discussion' || (stu && (stu.atas === 'Elder' || stu.atas === 'MS'));
            if ((stu && !(genderOk && discOk)) || (kind === 'chairman' && (part.studentId || (part.name || '').trim()))) {
                part.studentId = ''; part.name = ''; cleared.push('student'); // v57: chairman ang gaganap sa "Chairman's talk"
            }
            if (!k.assistant && (part.assistant || part.assistantId)) { part.assistantId = ''; part.assistant = ''; cleared.push('assistant'); }
            saveMeetingEditorData();
            renderStudentsView();
            if (cleared.length) alert(`Removed the ${cleared.join(' and ')} because they no longer fit the new part type.`);
        }
        function toggleIncludeElders(checked) {
            studentSettings.includeElders = !!checked;
            saveStudentSettings();
            renderStudentsView();
        }

        // --- Roster actions ---
        function setPersonGender(id, value) {
            const p = getPerson(id); if (!p) return;
            p.gender = normGender(value);
            saveData();
            renderStudentsView();
        }
        function setPersonActive(id, checked) {
            const p = getPerson(id); if (!p) return;
            p.active = !!checked;
            saveData();
            renderStudentsView();
        }
        function toggleRoster() { rosterOpen = !rosterOpen; renderStudentsView(); }
        function updateRosterFilter(field, value) {
            rosterFilter[field] = value;
            renderStudentsView();
            if (field === 'search') {
                const el = document.getElementById('rosterSearch');
                if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
            }
        }
        function addPersonManually() {
            const last = (document.getElementById('newPersonLast')?.value || '').trim();
            const first = (document.getElementById('newPersonFirst')?.value || '').trim();
            const atas = document.getElementById('newPersonAtas')?.value || 'Publisher';
            let gender = normGender(document.getElementById('newPersonGender')?.value || '');
            const pioneer = !!document.getElementById('newPersonPioneer')?.checked;
            const notes = (document.getElementById('newPersonNotes')?.value || '').trim();
            if (!last || !first) { alert('Enter both the first name and the last name.'); return; }
            if (people.some(p => normName(p.last) === normName(last) && normName(p.first) === normName(first))) { alert('This name is already in the roster.'); return; }
            if (!gender && (atas === 'Elder' || atas === 'MS')) gender = 'Brother';
            people.push({ id: `person-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, last, first, atas, pioneer, gender, notes, active: true });
            syncBrothersFromPeople();
            refreshBrotherCategories();
            saveData();
            renderStudentsView();
        }

        // Elder/MS sa roster → idagdag/i-update sa brothers list ng Assignments grid
        function syncBrothersFromPeople() {
            let added = 0, updated = 0;
            people.filter(p => (p.atas === 'Elder' || p.atas === 'MS') && p.active !== false).forEach(p => {
                const name = personName(p);
                const existing = brothers.find(b => normalizeBrotherName(b.name) === normalizeBrotherName(name));
                if (existing) {
                    if (existing.departed) { existing.isSelectable = existing.departedPrevSelectable !== false; delete existing.departed; delete existing.departedPrevSelectable; updated++; } // v76: bumalik
                    if (existing.category !== p.atas) { existing.category = p.atas; updated++; }
                } else {
                    const newId = `brother-${Date.now()}-${Math.random()}`;
                    brothers.push({ id: newId, name, isSelectable: true, category: p.atas });
                    brotherEligibility[newId] = {};
                    ASSIGNMENT_TYPES.forEach(type => { brotherEligibility[newId][type] = true; });
                    added++;
                }
            });
            return { added, updated };
        }



        // v75: i-export ang buong roster bilang Excel (sa backups folder), ayon sa kasalukuyang sort
        async function exportRoster() {
            if (!people.length) { alert('The roster is empty.'); return; }
            if (typeof XLSX === 'undefined') { alert('The Excel library did not load. Please refresh the page.'); return; }
            const hist = buildStudentHistory();
            const today = manilaTodayISO();
            const list = sortedRoster(people);
            const head = ['#', 'First Name', 'Last Name', 'Role', 'Pioneer', 'Brother/Sister', 'Active', 'Not available', 'Notes', 'Last part (as Student)', 'Last role'];
            const data = [head.map(t => xlCell(t, { bg: '1E3A5F', fg: 'FFFFFF', b: 1, al: 'center' }))];
            const roleBg = a => a === 'Elder' ? 'DBEAFE' : a === 'MS' ? 'CCFBF1' : a === 'Bible Student' ? 'FEF3C7' : null;
            list.forEach((p, i) => {
                const bg = i % 2 ? 'F9FAFB' : 'FFFFFF';
                const off = p.active === false;
                const fg = off ? '9CA3AF' : '111827';
                const past = (hist[p.id] || []).filter(e => e.date <= today);
                const ls = past.find(e => e.role === 'Estudyante');
                const la = past[0];
                const kind = e => STUDENT_KINDS[e.kind]?.short || e.kind;
                data.push([
                    xlCell(i + 1, { bg, fg, al: 'center' }),
                    xlCell(p.first || '', { bg, fg, b: 1 }),
                    xlCell(p.last || '', { bg, fg }),
                    xlCell(p.atas || '', { bg: roleBg(p.atas) || bg, fg, al: 'center' }),
                    xlCell(p.pioneer ? 'RP' : '', { bg, fg, al: 'center' }),
                    xlCell(p.gender || '', { bg: p.gender ? bg : 'FEF2F2', fg, al: 'center' }),
                    xlCell(off ? 'No' : 'Yes', { bg, fg, al: 'center' }),
                    xlCell(upcomingAway(awayRangesOf(p)).map(r => awayRangeText(r) + (r.note ? ` (${r.note})` : '')).join('; '), { bg, fg }),
                    xlCell(p.notes || '', { bg, fg, wrap: true }),
                    xlCell(ls ? `${kind(ls)} · ${xlDate(ls.date)}` : '', { bg, fg }),
                    xlCell(la ? `${roleLabel(la.role)} · ${kind(la)} · ${xlDate(la.date)}` : '', { bg, fg })
                ]);
            });
            const ws = XLSX.utils.aoa_to_sheet(data);
            ws['!cols'] = [{ wch: 5 }, { wch: 16 }, { wch: 16 }, { wch: 14 }, { wch: 8 }, { wch: 14 }, { wch: 8 }, { wch: 22 }, { wch: 30 }, { wch: 34 }, { wch: 40 }];
            ws['!autofilter'] = { ref: `A1:K${data.length}` };
            ws['!views'] = [{ state: 'frozen', ySplit: 1 }];
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'Roster');
            const name = `new-cong-roster-${today}.xlsx`;
            const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
            const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
            const where = await saveBackupJson(name, blob);
            const counts = {};
            people.forEach(p => { counts[p.atas || '—'] = (counts[p.atas || '—'] || 0) + 1; });
            const summary = PERSON_ATAS.filter(a => counts[a]).map(a => `${a}: ${counts[a]}`).join(' · ');
            alert((where === 'folder' ? `Roster saved to the "${lastSaveFolderName || BACKUP_SUBFOLDER}" folder!` : `Downloaded ${name}.`) +
                `\n(${name})\n\n${people.length} people — ${summary}\nSorted by ${ROSTER_SORTS[rosterSort.key]} (${rosterSort.dir === 'asc' ? 'A→Z' : 'Z→A'}).`);
        }


        // ==================== v76: lumipat ng kongregasyon — iisang pag-alis para sa Roster, Assignments tab at Schedule Editor ====================
        // Mula NGAYON (petsa ng pulong ≥ araw ng pag-alis): binabakante ang mga bahagi niya para mapalitan.
        // BAGO ngayon: walang binabago — nananatili ang pangalan niya sa mga bahaging nagampanan na niya.
        // Hindi binubura ang brother record (para lumabas pa rin ang pangalan sa mga nakaraang linggo); minamarkahan lang ng `departed`.
        function movedArchive() { if (!Array.isArray(studentSettings.movedAway)) studentSettings.movedAway = []; return studentSettings.movedAway; }
        function isDepartedOn(b, weekKey) { return !!(b && b.departed && meetingISO(weekKey) >= b.departed); }
        function moveAwayPlan(personId, brotherId, range) {
            const today = manilaTodayISO();
            const p = personId ? getPerson(personId) : null;
            const b = brotherId ? brothers.find(x => x.id === brotherId)
                : (p ? brothers.find(x => !x.departed && normalizeBrotherName(x.name) === normalizeBrotherName(personName(p))) : null);
            const nameKeys = new Set([p && personName(p), p && personLabel(p), p && `${p.last} ${p.first}`, b && b.name]
                .filter(Boolean).map(n => normName(n)).filter(Boolean));
            const isName = n => !!n && nameKeys.has(normName(n));
            // v81: may `range` → mga pulong lang sa loob ng panahong iyon (para sa "hindi available")
            const isFutureWeek = k => { const d = meetingISO(k); return d >= today && (!range || (d >= range.from && d <= range.to)); };
            const clearedGrid = assignments.filter(a => b && a.brotherId === b.id && isFutureWeek(a.date));
            const keptGrid = assignments.filter(a => b && a.brotherId === b.id && !isFutureWeek(a.date)).length;
            const clearedSunday = sundayAssignments.filter(sa => b && sa.brotherId === b.id && sa.date >= today);
            const stu = [];
            let keptStu = 0;
            Object.keys(meetingEditorData).forEach(key => {
                const m = key.match(/^week_(\d{4}-\d{2}-\d{2})$/);
                const md = meetingEditorData[key];
                if (!m || !md || typeof md !== 'object') return;
                const fut = isFutureWeek(m[1]);
                const hit = (id, name) => (p && id === p.id) || isName(name);
                const note = (what) => { if (fut) stu.push({ week: m[1], what }); else keptStu++; };
                if (hit(md.bibleReadingId, md.bibleReadingName)) note('Bible Reading');
                (md.ministryParts || []).forEach(pt => {
                    if (hit(pt.studentId, pt.name)) note(titleText(pt.title) || 'Student part');
                    if (hit(pt.assistantId, pt.assistant)) note(`${titleText(pt.title) || 'Student part'} (assistant)`);
                });
                (md.livingParts || []).forEach(pt => { if (isName(pt.name)) note(titleText(pt.title) || 'Living as Christians'); });
                Object.keys(md).filter(f => /^pamumuhayName\d+$/.test(f)).forEach(f => { if (isName(md[f])) note('Living as Christians'); });
            });
            return { today, p, b, isName, isFutureWeek, clearedGrid, keptGrid, clearedSunday, stu, keptStu };
        }
        function applyMoveAway(plan) {
            const { today, p, b, isName, isFutureWeek } = plan;
            // 1. Schedule Editor / Students tab: bakante mula ngayon; ang nakaraan ay nananatili ang pangalan
            Object.keys(meetingEditorData).forEach(key => {
                const m = key.match(/^week_(\d{4}-\d{2}-\d{2})$/);
                const md = meetingEditorData[key];
                if (!m || !md || typeof md !== 'object') return;
                const fut = isFutureWeek(m[1]);
                const hit = (id, name) => (p && id === p.id) || isName(name);
                if (hit(md.bibleReadingId, md.bibleReadingName)) { if (fut) md.bibleReadingName = ''; md.bibleReadingId = ''; }
                (md.ministryParts || []).forEach(pt => {
                    if (hit(pt.studentId, pt.name)) { if (fut) pt.name = ''; pt.studentId = ''; }
                    if (hit(pt.assistantId, pt.assistant)) { if (fut) pt.assistant = ''; pt.assistantId = ''; }
                });
                if (fut) {
                    (md.livingParts || []).forEach(pt => { if (isName(pt.name)) pt.name = ''; });
                    Object.keys(md).filter(f => /^pamumuhayName\d+$/.test(f)).forEach(f => { if (isName(md[f])) md[f] = ''; });
                }
            });
            // 2. Assignments tab + Sunday: alisin ang mga darating; ang mga nagampanan na ay nananatili
            if (b) {
                const gone = new Set(plan.clearedGrid.map(a => a.id));
                assignments = assignments.filter(a => !gone.has(a.id));
                const goneS = new Set(plan.clearedSunday.map(a => a.id));
                sundayAssignments = sundayAssignments.filter(a => !goneS.has(a.id));
                b.departedPrevSelectable = b.isSelectable !== false;
                b.departed = today;
                b.isSelectable = false;
            }
            // 3. Roster: alisin, pero itabi para maibalik (↩ Restore)
            if (p) people = people.filter(x => x.id !== p.id);
            movedArchive().push({ id: `moved-${Date.now()}`, date: today, name: p ? personLabel(p) : (b ? b.name : ''),
                person: p ? { ...p } : null, brotherId: b ? b.id : '', cleared: plan.clearedGrid.length + plan.clearedSunday.length + plan.stu.length });
            saveData();
            saveMeetingEditorData();
            saveStudentSettings();
        }
        function moveAwayMessage(plan) {
            const name = plan.p ? personLabel(plan.p) : plan.b.name;
            const up = [
                ...plan.clearedGrid.map(a => ({ d: a.date, t: typeLabel(a.type) })),
                ...plan.clearedSunday.map(a => ({ d: a.date, t: 'Weekend meeting' + (a.type ? ` — ${a.type}` : '') })),
                ...plan.stu.map(s => ({ d: s.week, t: s.what }))
            ].sort((x, y) => x.d.localeCompare(y.d));
            const kept = plan.keptGrid + plan.keptStu;
            return { name, up, kept,
                list: up.slice(0, 12).map(u => `   • ${shortDate(u.d)} — ${u.t}`).join('\n') + (up.length > 12 ? `\n   …and ${up.length - 12} more` : '') };
        }
        function moveAwayEverywhere(personId, brotherId) {
            const plan = moveAwayPlan(personId, brotherId);
            if (!plan.p && !plan.b) return;
            const msg = moveAwayMessage(plan);
            const day = shortDate(plan.today);
            if (!confirm(`Remove ${msg.name}? (moved to another congregation)\n\n` +
                `From today (${day}) on — ${msg.up.length ? `${msg.up.length} upcoming part(s) will be cleared so you can reassign them:\n${msg.list}` : 'no upcoming parts to clear.'}\n\n` +
                `Before today — ${msg.kept ? `${msg.kept} part(s) they already did stay as they are.` : 'nothing to keep.'}\n\n` +
                `They will be removed from the Roster${plan.b ? ', the Assignments tab' : ''} and the pick lists.\n` +
                `You can restore them later from "Moved away" in the Roster.\n\n` +
                `Tip: if they are only away for a while, uncheck "Active" instead.`)) return;
            applyMoveAway(plan);
            render();
            if (currentView === 'students') renderStudentsView();
            alert(`${msg.name} removed.\n\n` +
                (msg.up.length ? `${msg.up.length} upcoming part(s) are now empty — reassign them:\n${msg.list}\n\nRe-export the S-140 / S-89 for those weeks if they were already printed.` : 'No upcoming parts were affected.') +
                (msg.kept ? `\n\n${msg.kept} past part(s) still show their name.` : ''));
        }
        function restoreMovedAway(archiveId) {
            const arch = movedArchive();
            const e = arch.find(x => x.id === archiveId);
            if (!e) return;
            if (!confirm(`Restore ${e.name}?\n\nThey come back to the Roster${e.brotherId ? ' and the Assignments tab' : ''}.\nThe upcoming parts that were cleared on ${shortDate(e.date)} are NOT put back — assign them again if needed.`)) return;
            if (e.person && !people.some(p => p.id === e.person.id || normName(personName(p)) === normName(personName(e.person)))) people.push({ ...e.person });
            const b = e.brotherId ? brothers.find(x => x.id === e.brotherId) : null;
            if (b) { b.isSelectable = b.departedPrevSelectable !== false; delete b.departed; delete b.departedPrevSelectable; }
            studentSettings.movedAway = arch.filter(x => x.id !== archiveId);
            syncBrothersFromPeople();
            saveData(); saveStudentSettings();
            render();
            if (currentView === 'students') renderStudentsView();
        }


        // ==================== v80: Import Public Talk Schedule (PDF) ====================
        // Inaasahang ayos (hal. "Public Talk Schedule · Pansol"): bawat weekend ay nagsisimula sa "2026/12/26  130 - Pamagat",
        // kasunod ang "Public Speaker", "Chairman", "Watchtower Reader", "Closing Prayer", "Hospitality", "Away Speakers".
        let weekendImportState = null;
        const PT_LABELS = [
            ['talk', /^public\s+speaker\b\s*:?\s*(.*)$/i],
            ['chair', /^chairman\b\s*:?\s*(.*)$/i],
            ['wt', /^(?:watchtower|wt)\s+reader\b\s*:?\s*(.*)$/i],
            ['prayer', /^(?:closing|opening)\s+prayer\b\s*:?\s*(.*)$/i],
            ['hosp', /^hospitality\b\s*:?\s*(.*)$/i],
            ['away', /^away\s+speakers?\b\s*:?\s*(.*)$/i],
            ['skip', /^(?:interpreter|attendant|sound|platform|microphone|usher)s?\b.*$/i]
        ];
        function ptLines(page) {
            const items = [...page.items].sort((a, b) => a.y - b.y || a.x0 - b.x0);
            const lines = [];
            items.forEach(it => {
                const ln = lines.find(l => Math.abs(l.y - it.y) <= 2);
                if (ln) ln.items.push(it); else lines.push({ y: it.y, items: [it] });
            });
            return lines.sort((a, b) => a.y - b.y).map(l => {
                l.items.sort((a, b) => a.x0 - b.x0);
                return { y: l.y, x0: l.items[0].x0, text: l.items.map(i => i.s.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() };
            }).filter(l => l.text);
        }
        function ptSplitName(raw) {
            const s = String(raw || '').trim();
            const m = s.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
            return m ? { name: m[1].trim(), cong: m[2].trim() } : { name: s, cong: null };
        }
        function ptNotAPerson(name) {
            return !name || /^(co|c\.o\.?|tba|tbd|n\/?a|none|not available|-|—|circuit overseer)$/i.test(name.trim()) || /^invited\b|\bc\/o\b|^visiting\b/i.test(name.trim());
        }
        function parsePublicTalkPdfPages(pages) {
            const recs = [];
            let headerCong = '', cur = null, mode = '', labelsSeen = 0;
            pages.forEach((page, pi) => {
                mode = ''; // bagong pahina: may ulo ulit ang pahina
                ptLines(page).forEach(l => {
                    const t = l.text;
                    if (/^printed\b/i.test(t)) return;
                    const dm = t.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})\b\s*(.*)$/);
                    if (dm) {
                        cur = { date: `${dm[1]}-${dm[2].padStart(2, '0')}-${dm[3].padStart(2, '0')}`, title: dm[4].trim(), roles: [], away: [] };
                        recs.push(cur); mode = 'date';
                        return;
                    }
                    if (!cur) {
                        // ulo ng pahina: "Public Talk Schedule", pangalan ng kongregasyon, "December 2026 - February 2027"
                        const h = t.replace(/^public\s+talk\s+schedule\s*/i, '').trim();
                        if (pi === 0 && h && !/\d{4}/.test(h) && !headerCong) headerCong = h;
                        return;
                    }
                    if (/^public\s+talk\s+schedule\b/i.test(t) || (/\b(19|20)\d{2}\b.*-.*\b(19|20)\d{2}\b/.test(t) && !/[\/]/.test(t)) || (headerCong && normName(t) === normName(headerCong))) return;
                    const lab = PT_LABELS.find(([, re]) => re.test(t));
                    if (lab) {
                        labelsSeen++;
                        const val = t.match(lab[1])[1] || '';
                        mode = lab[0];
                        if (mode === 'talk' || mode === 'chair' || mode === 'wt' || mode === 'prayer') { if (val) cur.roles.push({ role: mode, raw: val }); }
                        else if (mode === 'away' && val) cur.away.push(val);
                        return;
                    }
                    // linyang walang label: karugtong ng pamagat, o pangalan sa ilalim ng "Away Speakers"
                    if (mode === 'date') cur.title = (cur.title + ' ' + t).trim();
                    else if (mode === 'away') cur.away.push(t);
                });
            });
            recs.forEach(r => {
                r.openingSong = (r.title.match(/\(\s*opening\s+song\s+(\d+)\s*\)/i) || [])[1] || '';
                r.title = r.title.replace(/\(\s*opening\s+song\s+\d+\s*\)/ig, '').replace(/\s+/g, ' ').trim();
                r.kind = /circuit\s+assembly|regional\s+convention|convention|asamblea|kombensiyon/i.test(r.title) ? 'assembly'
                    : (r.roles.some(x => x.role === 'talk' && /^co\b/i.test(ptSplitName(x.raw).name)) || /circuit\s+overseer/i.test(r.title)) ? 'co' : '';
                r.away = r.away.flatMap(a => String(a).split(/\s*[;,]\s*/)).map(s => s.trim()).filter(Boolean);
            });
            return { headerCong, weekends: recs.sort((a, b) => a.date.localeCompare(b.date)), labelsSeen };
        }
        function ptIsOurCong(cong, headerCong) {
            const n = s => normName(String(s || '').replace(/\bcongregation\b|\bcong\b\.?/ig, ''));
            const c = n(cong);
            if (!c) return false;
            return [headerCong, meetingSettings.congName].some(x => n(x) && n(x) === c);
        }
        // plano: bawat tungkulin → brother (o hindi kilala / nilaktawan), kasama ang mga 10-min talk na tatamaan
        function buildWeekendImportPlan(parsed, choices) {
            const rows = [], unknown = {}, weekNotes = {};
            const note = (d, s) => { (weekNotes[d] = weekNotes[d] || []).push(s); };
            parsed.weekends.forEach(w => {
                const thu = thursdayOfWeek(w.date);
                if (w.kind === 'assembly') note(w.date, getWeekType(thu) === 'assembly' ? `${w.title} — already marked in Special Weeks ✓` : `${w.title}. If this changes the midweek meeting that week, set it in 📅 Special Weeks (Schedule Editor).`);
                if (w.kind === 'co') note(w.date, getWeekType(thu) === 'co' ? `Circuit overseer visit — already marked in Special Weeks ✓` : `Circuit overseer visit. Mark the week of ${weekdayShort(meetingISO(thu))} ${shortDate(meetingISO(thu))} as "Circuit overseer visit" in 📅 Special Weeks (Schedule Editor).`);
                const add = (role, raw, isAway) => {
                    const sp = ptSplitName(raw);
                    const name = sp.name;
                    const base = { date: w.date, thu, role, pdfName: name, raw, title: role === 'talk' || role === 'away' ? w.title : '' };
                    if (ptNotAPerson(name)) { if (!/^(not available|n\/?a|-|—)$/i.test(name)) rows.push({ ...base, status: 'skip', reason: /^co\b|circuit overseer/i.test(name) ? 'circuit overseer' : 'not a name in your congregation' }); return; }
                    if (role === 'talk' && sp.cong !== null && sp.cong !== '' && !ptIsOurCong(sp.cong, parsed.headerCong)) { rows.push({ ...base, status: 'skip', reason: `visiting speaker (${sp.cong})` }); return; }
                    const r = pdfResolveName(name, choices);
                    const b = r.brother;
                    if (b && b.departed && w.date >= b.departed) { rows.push({ ...base, status: 'skip', reason: 'moved to another congregation' }); return; }
                    if (b) { rows.push({ ...base, status: 'ok', brotherId: b.id, brotherName: b.name, via: r.via }); return; }
                    const key = normName(name);
                    unknown[key] = unknown[key] || { key, pdfName: name };
                    rows.push({ ...base, status: 'unknown', key });
                };
                w.roles.forEach(x => add(x.role, x.raw));
                w.away.forEach(a => add('away', a, true));
            });
            // 10-min talk na tatamaan ng mga bagong public talk
            const conflicts = [];
            rows.filter(r => r.status === 'ok' && (r.role === 'talk' || r.role === 'away')).forEach(r => {
                [r.thu, addDaysISO(r.thu, 7)].forEach(thu => {
                    const a = assignments.find(x => x.type === '10 mins talk' && x.date === thu && x.brotherId === r.brotherId);
                    if (!a || isNoMeetingWeek(thu)) return;
                    const ms = d => new Date(d + 'T12:00:00+08:00').getTime();
                    const days = Math.round((ms(r.date) - ms(meetingISO(thu))) / 86400000);
                    conflicts.push({ name: r.brotherName, talkDate: r.date, tenDate: thu, days, past: thu < thursdayOfWeek(manilaTodayISO()) });
                });
            });
            return { rows, unknown, weekNotes, conflicts };
        }
        async function handleWeekendPdfImport(event) {
            const file = event.target.files[0];
            event.target.value = '';
            if (!file) return;
            try {
                const pages = await readPdfTextItems(file);
                const parsed = parsePublicTalkPdfPages(pages);
                if (!parsed.weekends.length || !parsed.labelsSeen) {
                    alert('No weekends were found in this PDF.\n\nIt should be a Public Talk Schedule with dates like "2026/12/26" followed by "Public Speaker", "Chairman", "Watchtower Reader".\n(For the midweek schedule, use 📥 Import Schedule (PDF) in the Schedule Editor.)');
                    return;
                }
                const st = { fileName: file.name, parsed, choices: {}, nameList: [] };
                const first = buildWeekendImportPlan(parsed, {});
                Object.values(first.unknown).forEach(u => {
                    st.nameList.push(u);
                    const sg = pdfSuggestions(u.pdfName, 'brother');
                    if (sg.length && sg[0].sc >= 5 && (!sg[1] || sg[1].sc < sg[0].sc)) st.choices[u.key] = sg[0].n;
                });
                weekendImportState = st;
                renderWeekendImportPreview();
                document.getElementById('weekendImportModal').classList.remove('hidden');
                document.body.classList.add('modal-open');
            } catch (e) {
                alert('Error reading the PDF: ' + (e && e.message ? e.message : e));
            }
        }
        function setWeekendNameChoice(key, value) {
            if (!weekendImportState) return;
            if (value) weekendImportState.choices[key] = value; else delete weekendImportState.choices[key];
            renderWeekendImportPreview();
        }
        function renderWeekendImportPreview() {
            const st = weekendImportState; if (!st) return;
            const plan = buildWeekendImportPlan(st.parsed, st.choices);
            const c = document.getElementById('weekendImportContent');
            const sm = document.getElementById('weekendImportSummary');
            const ok = plan.rows.filter(r => r.status === 'ok');
            const talks = ok.filter(r => r.role === 'talk' || r.role === 'away').length;
            const unresolved = st.nameList.filter(n => !st.choices[n.key]).length;
            const ws = st.parsed.weekends;
            if (sm) sm.textContent = `${st.fileName} · ${ws.length} weekend(s), ${shortDate(ws[0].date)} – ${shortDate(ws[ws.length - 1].date)} · ${talks} public talk(s) by your brothers · ${ok.length - talks} other part(s)` + (unresolved ? ` · ${unresolved} name(s) to choose` : '');
            let h = '';
            if (plan.conflicts.length) {
                h += `<div class="s38-banner">🎤 <b>${plan.conflicts.length} 10-min talk${plan.conflicts.length === 1 ? '' : 's'}</b> already given to a brother with a public talk next to it:
                    <ul class="s38-list" style="margin-left:18px;list-style:disc">${plan.conflicts.map(x => `<li>${escHtml(x.name)} — 10-min talk ${weekdayShort(meetingISO(x.tenDate))} ${shortDate(x.tenDate)}, public talk ${weekdayShort(x.talkDate)} ${shortDate(x.talkDate)} (${Math.abs(x.days)} days ${x.days < 0 ? 'before' : 'after'})${x.past ? ' · already done' : ''}</li>`).join('')}</ul>
                    After you apply, the Assignments tab shows a button to give the upcoming ones to someone else.</div>`;
            }
            if (st.nameList.length) {
                h += `<div class="pdi-names"><div class="pdi-h">Names not in the Assignments list — choose who they are (the app will remember)</div>`;
                st.nameList.forEach(nr => {
                    const chosen = st.choices[nr.key] || '';
                    const sg = pdfSuggestions(nr.pdfName, 'brother').map(x => x.n);
                    const rest = pdfNamePool('brother').filter(n => !sg.includes(n)).sort((a, b) => a.localeCompare(b));
                    const opt = n => `<option value="${escHtml(n)}" ${n === chosen ? 'selected' : ''}>${escHtml(n)}</option>`;
                    h += `<div class="pdi-name-row"><span class="pdi-pdfname">“${escHtml(nr.pdfName)}”</span><span class="pdi-arrow">→</span>
                        <select onchange="setWeekendNameChoice('${escHtml(nr.key)}', this.value)">
                            <option value="">— choose (or skip) —</option>
                            ${sg.length ? `<optgroup label="Closest match">${sg.map(opt).join('')}</optgroup>` : ''}
                            <optgroup label="Brothers in the Assignments list">${rest.map(opt).join('')}</optgroup>
                        </select>${chosen ? '' : '<span class="pdi-muted">skipped until chosen</span>'}</div>`;
                });
                h += `</div>`;
            }
            ws.forEach(w => {
                const rs = plan.rows.filter(r => r.date === w.date);
                const notes = plan.weekNotes[w.date] || [];
                h += `<div class="border rounded-lg p-3 mb-2"><div class="font-semibold text-gray-900">${weekdayShort(w.date)} ${new Date(w.date + 'T12:00:00+08:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}${w.title ? ` <span class="font-normal text-gray-600">· ${escHtml(w.title)}</span>` : ''}</div>`;
                notes.forEach(n => { h += `<div class="text-sm text-amber-700">ℹ ${escHtml(n)}</div>`; });
                rs.forEach(r => {
                    const lab = WEEKEND_ROLES[r.role].label;
                    const who = r.status === 'ok' ? `<b>${escHtml(r.brotherName)}</b>${r.via ? ` <span class="pdi-muted">(“${escHtml(r.pdfName)}”)</span>` : ''}`
                        : r.status === 'unknown' ? `<span class="text-red-700">“${escHtml(r.pdfName)}” — choose above</span>`
                        : `<span class="pdi-muted">“${escHtml(r.pdfName)}” — skipped: ${escHtml(r.reason)}</span>`;
                    h += `<div class="text-sm">${r.role === 'talk' || r.role === 'away' ? '🎤 ' : ''}${lab}: ${who}</div>`;
                });
                if (!rs.length && !notes.length) h += `<div class="text-sm pdi-muted">No parts listed.</div>`;
                h += `</div>`;
            });
            if (c) c.innerHTML = h;
        }
        function closeWeekendImportModal() {
            document.getElementById('weekendImportModal').classList.add('hidden');
            document.body.classList.remove('modal-open');
            weekendImportState = null;
        }
        function applyWeekendImport() {
            const st = weekendImportState; if (!st) return;
            const plan = buildWeekendImportPlan(st.parsed, st.choices);
            const ok = plan.rows.filter(r => r.status === 'ok');
            const weeks = new Set(st.parsed.weekends.map(w => thursdayOfWeek(w.date)));
            const byWeekBro = new Set(ok.map(r => `${r.thu}|${r.brotherId}`));
            pushAssignmentUndoState();
            const before = sundayAssignments.length;
            // palitan ang dating naka-import sa mga linggong ito; ang manual na marka ng ibang brother ay naiiwan
            sundayAssignments = sundayAssignments.filter(sa => {
                const wk = thursdayOfWeek(sa.date);
                if (!weeks.has(wk)) return true;
                return !(sa.source === 'pdf' || byWeekBro.has(`${wk}|${sa.brotherId}`));
            });
            const removed = before - sundayAssignments.length;
            const noteFor = d => (plan.weekNotes[d] || []).map(n => n.replace(/ — already marked.*$/, '').replace(/\. (If this|Mark the week).*$/, '')).join(' · ');
            ok.forEach(r => {
                const e = { id: `sunday-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, brotherId: r.brotherId, date: r.date, role: r.role, source: 'pdf' };
                if (r.title) e.title = r.title;
                const n = noteFor(r.date); if (n) e.weekNote = n;
                sundayAssignments.push(e);
            });
            // Sabado ba ang weekend meeting? (para sa manual na pagmamarka sa mga linggong wala sa PDF)
            const days = st.parsed.weekends.map(w => new Date(w.date + 'T12:00:00+08:00').getDay());
            const sat = days.filter(d => d === 6).length;
            if (sat * 2 > days.length) { meetingSettings.weekendDay = 6; saveMeetingSettings(); }
            let remembered = 0;
            Object.entries(st.choices).forEach(([key, canon]) => { if (canon && nameAliases[key] !== canon) { nameAliases[key] = canon; remembered++; } });
            if (remembered) saveNameAliases();
            saveData();
            closeWeekendImportModal();
            render();
            const talks = ok.filter(r => r.role === 'talk' || r.role === 'away').length;
            const skipped = plan.rows.filter(r => r.status !== 'ok');
            const conf = findPublicTalkConflicts();
            alert(`Imported ${st.parsed.weekends.length} weekend(s): ${talks} public talk(s) and ${ok.length - talks} other part(s).` +
                (removed ? `\nReplaced ${removed} earlier weekend mark(s) for these weeks.` : '') +
                (skipped.length ? `\nSkipped ${skipped.length}: ${[...new Set(skipped.map(r => `${r.pdfName}${r.reason ? ' (' + r.reason + ')' : ''}`))].slice(0, 5).join(', ')}${skipped.length > 5 ? '…' : ''}` : '') +
                (remembered ? `\nRemembered ${remembered} name match(es).` : '') +
                (conf.length ? `\n\n🎤 ${conf.length} upcoming 10-min talk(s) are next to the brother's public talk — open the Assignments tab to change them.` : `\n\nNo upcoming 10-min talk is next to a public talk. 👍`) +
                `\n\nUndo with ↩ Undo Last (Assignments tab).`);
        }


        // ==================== v81: Hindi available (may petsa) ====================
        // Naka-save sa tao sa Roster (p.away = [{from, to, note}]); para sa brother na wala sa Roster, sa brother mismo.
        // Sa mga petsang iyon: hindi siya isinasama ng Auto-Assign at ng mga pick list; kusang bumabalik pagkatapos.
        let awayEditing = null; // { kind: 'p' | 'b', id }
        function awayRangesOf(o) { return o && Array.isArray(o.away) ? o.away : []; }
        function brotherAwayRanges(b) { if (!b) return []; const p = findRosterPersonForBrother(b); return awayRangesOf(p).concat(awayRangesOf(b)); }
        function awayHit(ranges, thursday) { const d = meetingISO(thursday); return ranges.find(r => r.from <= d && d <= r.to) || null; }
        function personAwayOn(p, thursday) { return awayHit(awayRangesOf(p), thursday); }
        function brotherAwayOn(b, thursday) { return awayHit(brotherAwayRanges(b), thursday); }
        function awayRangeText(r) { return r.from === r.to ? shortDate(r.from) : `${shortDate(r.from)}–${shortDate(r.to)}`; }
        function awayText(r) { return `Not available ${awayRangeText(r)}${r.note ? ` (${r.note})` : ''}`; }
        function upcomingAway(ranges) { const t = manilaTodayISO(); return ranges.filter(r => r.to >= t).sort((a, b) => a.from.localeCompare(b.from)); }
        function awayBadge(ranges) {
            const up = upcomingAway(ranges);
            if (!up.length) return '';
            const t = manilaTodayISO();
            const now = up.find(r => r.from <= t);
            return `<span class="away-badge" title="${escHtml(up.map(awayText).join('\n'))}">🚫 ${now ? `away until ${shortDate(now.to)}` : awayRangeText(up[0])}${up.length > 1 ? ` +${up.length - 1}` : ''}</span>`;
        }
        // kanino naka-save: ang tao sa Roster kung mayroon, kung wala ang brother
        function awayOwner(kind, id) {
            if (kind === 'p') return getPerson(id);
            const b = brothers.find(x => x.id === id);
            return b ? (findRosterPersonForBrother(b) || b) : null;
        }
        function awayOwnerName(o) { return o ? (o.first !== undefined ? personLabel(o) : o.name) : ''; }
        function openAwayEditor(kind, id) {
            awayEditing = awayEditing && awayEditing.kind === kind && awayEditing.id === id ? null : { kind, id };
            if (kind === 'p') renderStudentsView(); else renderAssignmentSelectionModal();
        }
        function closeAwayEditor() { const k = awayEditing && awayEditing.kind; awayEditing = null; if (k === 'b') renderAssignmentSelectionModal(); else renderStudentsView(); }
        function renderAwayEditor(kind, id) {
            const o = awayOwner(kind, id);
            if (!o) return '';
            const up = upcomingAway(awayRangesOf(o));
            const viaRoster = kind === 'b' && o.first !== undefined;
            return `<div class="away-ed">
                <div class="away-ed-h">🗓 Not available — ${escHtml(awayOwnerName(o))}${viaRoster ? ' <span class="stu-muted">(saved in the Roster)</span>' : ''}</div>
                ${up.length ? `<div class="away-list">${up.map(r => {
                    const i = awayRangesOf(o).indexOf(r);
                    return `<span class="away-item">${escHtml(awayRangeText(r))}${r.note ? ` · ${escHtml(r.note)}` : ''}<button class="stu-x" title="Remove" onclick="removeAway('${kind}', '${id}', ${i})">✕</button></span>`;
                }).join('')}</div>` : '<div class="stu-muted" style="font-size:12px">No dates yet.</div>'}
                <div class="away-form">
                    <label>From <input type="date" id="awayFrom-${kind}" value="${manilaTodayISO()}"></label>
                    <label>To <input type="date" id="awayTo-${kind}"></label>
                    <input type="text" id="awayNote-${kind}" placeholder="Reason (optional), e.g. probinsiya">
                    <button class="btn-primary text-sm" onclick="saveAway('${kind}', '${id}')">+ Add</button>
                    <button class="btn-secondary text-sm" onclick="closeAwayEditor()">Close</button>
                </div>
                <div class="stu-hint">On these dates they are left out of Auto-Assign and the pick lists, then come back by themselves. The date is the meeting day.</div>
            </div>`;
        }
        // mga bahagi niya sa loob ng panahon (mula ngayon) — gamit ang parehong paghahanap ng moved-away
        function awayPlan(o, range) {
            const isPerson = o && o.first !== undefined;
            return moveAwayPlan(isPerson ? o.id : null, isPerson ? null : o.id, range);
        }
        function applyAwayClear(plan) {
            const { p, b, isName, isFutureWeek } = plan;
            Object.keys(meetingEditorData).forEach(key => {
                const m = key.match(/^week_(\d{4}-\d{2}-\d{2})$/);
                const md = meetingEditorData[key];
                if (!m || !md || typeof md !== 'object' || !isFutureWeek(m[1])) return;
                const hit = (id, name) => (p && id === p.id) || isName(name);
                if (hit(md.bibleReadingId, md.bibleReadingName)) { md.bibleReadingName = ''; md.bibleReadingId = ''; }
                (md.ministryParts || []).forEach(pt => {
                    if (hit(pt.studentId, pt.name)) { pt.name = ''; pt.studentId = ''; }
                    if (hit(pt.assistantId, pt.assistant)) { pt.assistant = ''; pt.assistantId = ''; }
                });
                (md.livingParts || []).forEach(pt => { if (isName(pt.name)) pt.name = ''; });
                Object.keys(md).filter(f => /^pamumuhayName\d+$/.test(f)).forEach(f => { if (isName(md[f])) md[f] = ''; });
            });
            if (b) { const gone = new Set(plan.clearedGrid.map(a => a.id)); assignments = assignments.filter(a => !gone.has(a.id)); }
        }
        function saveAway(kind, id) {
            const o = awayOwner(kind, id);
            if (!o) return;
            const from = (document.getElementById(`awayFrom-${kind}`) || {}).value || '';
            let to = (document.getElementById(`awayTo-${kind}`) || {}).value || '';
            const note = ((document.getElementById(`awayNote-${kind}`) || {}).value || '').trim();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) { alert('Choose the first day they are not available.'); return; }
            if (!/^\d{4}-\d{2}-\d{2}$/.test(to)) to = from;
            if (to < from) { alert('"To" is before "From". Check the dates.'); return; }
            const today = manilaTodayISO();
            if (to < today) { alert('That time is already over.'); return; }
            pushAssignmentUndoState(true);
            o.away = awayRangesOf(o).filter(r => r.to >= today); // tanggalin ang mga lumipas na
            o.away.push({ from, to, note });
            o.away.sort((a, b) => a.from.localeCompare(b.from));
            const plan = awayPlan(o, { from, to });
            const parts = [
                ...plan.clearedGrid.map(a => ({ d: a.date, t: typeLabel(a.type) })),
                ...plan.stu.map(s => ({ d: s.week, t: s.what }))
            ].sort((x, y) => x.d.localeCompare(y.d));
            let cleared = 0;
            if (parts.length && confirm(`${awayOwnerName(o)} is not available ${awayRangeText({ from, to })}, but has ${parts.length} part(s) in that time:\n\n` +
                parts.slice(0, 12).map(u => `   • ${shortDate(u.d)} — ${u.t}`).join('\n') + (parts.length > 12 ? `\n   …and ${parts.length - 12} more` : '') +
                `\n\nClear them so you can give them to someone else?\n(Cancel = keep them; a warning will show until you change them.)`)) {
                applyAwayClear(plan);
                cleared = parts.length;
            }
            saveData();
            saveMeetingEditorData();
            render();
            if (kind === 'b') renderAssignmentSelectionModal();
            appToast(`🗓 ${awayOwnerName(o)}: ${awayText({ from, to, note })}.` +
                (cleared ? `\n${cleared} part(s) cleared — reassign them (✨ Auto-Assign or by hand).` : parts.length ? `\n${parts.length} part(s) kept — see the warning.` : '') +
                `\nThey come back by themselves after ${shortDate(to)}.`, 'ok', 12000);
        }
        function removeAway(kind, id, idx) {
            const o = awayOwner(kind, id);
            if (!o || !awayRangesOf(o)[idx]) return;
            o.away.splice(idx, 1);
            saveData();
            render();
            if (kind === 'b') renderAssignmentSelectionModal();
        }
        function confirmAway(brotherId, date) {
            const b = brothers.find(x => x.id === brotherId);
            const r = brotherAwayOn(b, date);
            if (!r) return true;
            return confirm(`${b.name} is ${awayText(r).replace(/^Not/, 'not')}.\n\nAssign anyway?`);
        }
        // mga darating na bahagi ng taong hindi available sa araw na iyon
        function findAwayConflicts() {
            const fromThu = thursdayOfWeek(manilaTodayISO());
            const grid = assignments.filter(a => a.date >= fromThu && !isNoMeetingWeek(a.date))
                .map(a => ({ a, b: brothers.find(x => x.id === a.brotherId) }))
                .map(c => ({ ...c, r: c.b ? brotherAwayOn(c.b, c.a.date) : null })).filter(c => c.r)
                .sort((x, y) => x.a.date.localeCompare(y.a.date));
            const stu = [];
            Object.keys(meetingEditorData).forEach(key => {
                const m = key.match(/^week_(\d{4}-\d{2}-\d{2})$/);
                if (!m || m[1] < fromThu || isNoMeetingWeek(m[1])) return;
                const md = meetingEditorData[key] || {};
                const chk = (id, name, what) => {
                    const p = (id && getPerson(id)) || findPersonByName(name);
                    const r = p ? personAwayOn(p, m[1]) : null;
                    if (r) stu.push({ thu: m[1], p, r, what });
                };
                chk(md.bibleReadingId, md.bibleReadingName, 'Bible Reading');
                (md.ministryParts || []).forEach(pt => {
                    if (isLeaderKind(getPartKind(pt))) return;
                    chk(pt.studentId, pt.name, titleText(pt.title) || 'Student part');
                    chk(pt.assistantId, pt.assistant, `${titleText(pt.title) || 'Student part'} (assistant)`);
                });
            });
            stu.sort((x, y) => x.thu.localeCompare(y.thu));
            return { grid, stu };
        }
        function renderAwayBanner(which) {
            const c = findAwayConflicts();
            const list = which === 'grid' ? c.grid : c.stu;
            if (!list.length) return '';
            const items = which === 'grid'
                ? list.map(x => `<li>${shortDate(x.a.date)} ${escHtml(typeLabel(x.a.type))}: ${escHtml(x.b.name)} — ${escHtml(awayText(x.r))}</li>`)
                : list.map(x => `<li>${shortDate(x.thu)} ${escHtml(x.what)}: ${escHtml(personLabel(x.p))} — ${escHtml(awayText(x.r))}</li>`);
            return `<div class="s38-banner">🚫 <b>${list.length} upcoming part${list.length === 1 ? '' : 's'}</b> ${list.length === 1 ? 'is' : 'are'} given to someone who is not available that day
                <ul class="s38-list" style="margin-left:18px;list-style:disc">${items.slice(0, 10).join('')}${list.length > 10 ? `<li>…and ${list.length - 10} more</li>` : ''}</ul>
                <button class="btn-primary text-sm" onclick="${which === 'grid' ? 'fixAwayGridConflicts()' : 'clearAwayStudentConflicts()'}">${which === 'grid' ? '🔁 Give these to someone else' : '🧹 Clear these parts'}</button>
                ${which === 'grid' ? '' : '<span class="text-xs text-gray-600" style="margin-left:8px">Then use ✨ Auto-Assign or pick by hand.</span>'}</div>`;
        }
        function fixAwayGridConflicts() {
            const list = findAwayConflicts().grid;
            if (!list.length) return;
            const backup = JSON.parse(JSON.stringify(assignments));
            const plan = [];
            list.forEach(c => {
                assignments = assignments.filter(x => x.id !== c.a.id);
                const sug = getSuggestionsForSlot(c.a.date, c.a.type) || [];
                const pick = sug.find(s => s.tier < 2 && s.brother.id !== c.a.brotherId) || sug.find(s => s.brother.id !== c.a.brotherId);
                plan.push({ c, to: pick ? pick.brother : null });
                if (pick) assignments.push({ ...c.a, id: `tmp-${Math.random()}`, brotherId: pick.brother.id }); else assignments.push(c.a);
            });
            assignments = backup;
            const moves = plan.filter(p => p.to), stuck = plan.filter(p => !p.to);
            if (!moves.length) { alert('No other brother is available for these weeks. Change them by hand in the grid.'); return; }
            if (!confirm(`Give these parts to someone else?\n\n` + moves.map(p => `• ${shortDate(p.c.a.date)} ${typeLabel(p.c.a.type)}: ${p.c.b.name} → ${p.to.name}`).join('\n') +
                (stuck.length ? `\n\nNo one else is free for: ${stuck.map(p => `${shortDate(p.c.a.date)} ${typeLabel(p.c.a.type)}`).join(', ')} (left as is).` : ''))) return;
            pushAssignmentUndoState();
            moves.forEach(p => {
                assignments = assignments.filter(x => x.id !== p.c.a.id);
                assignments.push({ ...p.c.a, id: `assignment-${Date.now()}-${Math.random()}`, brotherId: p.to.id });
            });
            saveData();
            render();
            appToast(`Changed ${moves.length} part(s). Re-export the S-140 for those weeks if it was already shared.`, 'ok');
        }
        function clearAwayStudentConflicts() {
            const list = findAwayConflicts().stu;
            if (!list.length) return;
            if (!confirm(`Clear these ${list.length} student part(s)?\n\n` + list.slice(0, 12).map(x => `• ${shortDate(x.thu)} ${x.what}: ${personLabel(x.p)}`).join('\n'))) return;
            pushAssignmentUndoState(true);
            list.forEach(x => {
                const md = getWeekData(x.thu);
                const hit = (id, name) => id === x.p.id || normName(name) === normName(personName(x.p));
                if (hit(md.bibleReadingId, md.bibleReadingName)) { md.bibleReadingName = ''; md.bibleReadingId = ''; }
                (md.ministryParts || []).forEach(pt => {
                    if (hit(pt.studentId, pt.name)) { pt.name = ''; pt.studentId = ''; }
                    if (hit(pt.assistantId, pt.assistant)) { pt.assistant = ''; pt.assistantId = ''; }
                });
            });
            saveMeetingEditorData();
            renderStudentsView();
            appToast(`Cleared ${list.length} student part(s). Use ✨ Auto-Assign or pick by hand.`, 'ok');
        }


        // ==================== v81: Tala ng S-89 na naibigay na ====================
        // Naka-save sa bahagi mismo (part.s89Given / md.bibleS89Given = { who, on }). Ang "who" ay ang pangalan ng estudyante|assistant
        // noong ibinigay — kapag nagbago ang pangalan, hindi na ito bilang na naibigay (kailangan ng bagong slip).
        const S89_GIVE_DAYS = 21; // S-38: ibigay nang hindi bababa sa 3 linggo bago ang pulong
        function s89Holder(thu, slot) {
            const md = getWeekData(thu);
            if (slot === 'bible') return { md, get: () => md.bibleS89Given, set: v => { if (v) md.bibleS89Given = v; else delete md.bibleS89Given; } };
            const pt = (md.ministryParts || [])[slot];
            return pt ? { md, get: () => pt.s89Given, set: v => { if (v) pt.s89Given = v; else delete pt.s89Given; } } : null;
        }
        function s89WhoKey(slip) { return normName(slip.student) + '|' + normName(slip.assistant || ''); }
        function s89SlipFor(thu, slot) { return collectS89SlipsForWeek(thu).slips.find(s => String(s.slot) === String(slot)) || null; }
        // { given, on, stale } — stale = naibigay na pero nagbago ang pangalan pagkatapos
        function s89Status(thu, slot) {
            const sl = s89SlipFor(thu, slot);
            const hd = s89Holder(thu, slot);
            const g = hd && hd.get();
            if (!sl || !g) return { given: false, stale: false, slip: sl };
            const same = g.who === s89WhoKey(sl);
            return { given: same, on: g.on, stale: !same, slip: sl };
        }
        function setS89Given(thu, slot, checked) {
            const sl = s89SlipFor(thu, slot), hd = s89Holder(thu, slot);
            if (!sl || !hd) return;
            hd.set(checked ? { who: s89WhoKey(sl), on: manilaTodayISO() } : null);
            saveMeetingEditorData();
            renderStudentsView();
        }
        function toggleWeekS89Given(thu) {
            const slips = collectS89SlipsForWeek(thu).slips;
            if (!slips.length) return;
            const all = slips.every(sl => s89Status(thu, sl.slot).given);
            slips.forEach(sl => { const hd = s89Holder(thu, sl.slot); if (hd) hd.set(all ? null : { who: s89WhoKey(sl), on: manilaTodayISO() }); });
            saveMeetingEditorData();
            renderStudentsView();
            appToast(all ? `Unmarked the S-89 slips for ${shortDate(thu)}.` : `✓ Marked ${slips.length} S-89 slip(s) for ${shortDate(thu)} as given.`, 'ok', 5000);
        }
        function s89GivenControl(thu, slot) {
            const st = s89Status(thu, slot);
            if (!st.slip) return '';
            const d = daysUntil(thu);
            const late = !st.given && d >= 0 && d < S89_GIVE_DAYS;
            const slotArg = slot === 'bible' ? `'bible'` : slot;
            return `<label class="s89-given${st.given ? ' is-given' : late ? ' is-late' : ''}" title="Tick when the S-89 slip has been given to the student">
                <input type="checkbox" ${st.given ? 'checked' : ''} onchange="setS89Given('${thu}', ${slotArg}, this.checked)">
                ${st.given ? `Slip given ${shortDate(st.on)}` : st.stale ? '⚠ name changed — give the new slip' : late ? `⏰ Slip not given (${d} day${d === 1 ? '' : 's'} left)` : 'Slip given'}</label>`;
        }
        function weekS89Summary(thu) {
            const slips = collectS89SlipsForWeek(thu).slips;
            if (!slips.length) return '';
            const n = slips.filter(sl => s89Status(thu, sl.slot).given).length;
            const all = n === slips.length;
            return `<button class="stu-s89wk${all ? ' s89-all' : ''}" title="${all ? 'All slips given — click to unmark' : 'Mark every slip of this week as given'}" onclick="toggleWeekS89Given('${thu}')">${all ? '✓ All slips given' : `✓ ${n}/${slips.length} given`}</button>`;
        }
        // mga slip na hindi pa naibibigay para sa mga pulong sa loob ng 3 linggo (lahat ng buwan)
        function findLateS89() {
            const out = [];
            const fromThu = thursdayOfWeek(manilaTodayISO());
            Object.keys(meetingEditorData).forEach(key => {
                const m = key.match(/^week_(\d{4}-\d{2}-\d{2})$/);
                if (!m || m[1] < fromThu || isNoMeetingWeek(m[1])) return;
                const d = daysUntil(m[1]);
                if (d < 0 || d >= S89_GIVE_DAYS) return;
                collectS89SlipsForWeek(m[1]).slips.forEach(sl => { const st = s89Status(m[1], sl.slot); if (!st.given) out.push({ thu: m[1], sl, d, stale: st.stale }); });
            });
            return out.sort((a, b) => a.thu.localeCompare(b.thu) || a.sl.partNo - b.sl.partNo);
        }
        function renderS89LateBanner() {
            const list = findLateS89();
            if (!list.length) return '';
            return `<div class="s38-banner">🧾 <b>${list.length} S-89 slip${list.length === 1 ? '' : 's'}</b> not given yet for meetings in the next 3 weeks (S-38: give them 3 weeks ahead)
                <ul class="s38-list" style="margin-left:18px;list-style:disc">${list.slice(0, 12).map(x =>
                    `<li>${meetingDayName(x.thu).slice(0, 3)} ${shortDate(x.thu)} #${x.sl.partNo} ${escHtml(x.sl.student)}${x.sl.assistant ? ' & ' + escHtml(x.sl.assistant) : ''} — ${x.d} day${x.d === 1 ? '' : 's'} left${x.stale ? ' · name changed after the slip was given' : ''}</li>`).join('')}${list.length > 12 ? `<li>…and ${list.length - 12} more</li>` : ''}</ul>
                <span class="text-xs">Tick "Slip given" on each part once it is handed out (or ✓ on the week bar).</span></div>`;
        }

        // --- Render ---
        function renderStudentsView() {
            studentShuffleKey = null;
            const container = document.getElementById('studentsContent');
            if (!container) return;
            const monthStr = document.getElementById('monthSelect').value;
            const [year, month] = monthStr.split('-').map(Number);
            const thursdays = getThursdaysForMonthByWeekStart(year, month);
            const missingGender = people.filter(p => p.active !== false && !p.gender).length;

            let html = '';
            html += `<div class="stu-toolbar">
                <button onclick="toggleRoster()" class="btn-secondary">👥 Roster (${people.length}) ${rosterOpen ? '▲' : '▼'}</button>
                <button onclick="exportRoster()" class="btn-secondary" title="Save the whole roster as an Excel file (backups folder)">📤 Export Roster</button>
                <span class="stu-divider"></span>
                ${renderAutoRangeControls()}
                <button onclick="startStudentAutoAssign()" class="btn-primary" title="Fill the empty student slots in the chosen months fairly">✨ Auto-Assign</button>
                <button onclick="clearStudentPartsForMonth()" class="btn-secondary" title="Clear every student name for this month">🧹 Clear Month</button>
                <button onclick="exportS89Slips()" class="btn-secondary" title="Make one S-89 JPEG slip per student for this month (saved to the S-89 Slips folder inside your schedule folder)">🧾 S-89 Slips</button>
                ${studentUndo ? `<button onclick="undoStudentAutoAssign()" class="btn-secondary" title="Remove the names added by the last auto-assign">↩ Undo Auto-Assign</button>` : ''}
                <label class="stu-check"><input type="checkbox" ${studentSettings.includeElders ? 'checked' : ''} onchange="toggleIncludeElders(this.checked)"> Include elders in student parts</label>
            </div>`;
            if (people.length === 0) {
                // v75: wala nang Masterlist import — idagdag ang mga tao sa Roster, o ibalik ang isang 💾 backup
                html += `<div class="stu-empty">The roster is empty. Add people with <b>+ Add</b> below, or restore a 💾 backup.</div>`;
                html += renderRosterPanel();
                container.innerHTML = html;
                return;
            }
            if (missingGender) {
                html += `<div class="stu-warn">⚠ ${missingGender} ${missingGender === 1 ? 'person has' : 'people have'} no Brother/Sister set, so they don't appear in the pick lists.
                    <a href="#" onclick="rosterOpen=true;rosterFilter.missingGenderOnly=true;renderStudentsView();return false;">Show them in the Roster</a></div>`;
            }
            if (rosterOpen) html += renderRosterPanel();
            html += renderStudentIssuesBanner();
            html += renderAwayBanner('students'); // v81
            html += renderS89LateBanner(); // v81
            html += renderNoMeetingBanner();

            thursdays.forEach(thursday => { html += renderStudentWeek(thursday); });
            container.innerHTML = html;
        }

        function renderStudentWeek(thursday) {
            const md = meetingEditorData[getMeetingEditorKey(thursday)] || {};
            const parts = md.ministryParts || [];
            const dateLabel = new Date(dispISO(thursday) + 'T12:00:00+08:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
            const wt = getWeekType(thursday);
            const noMtg = WEEK_TYPES[wt].noMeeting;
            const wkBtn = noMtg ? '' : `<button class="stu-s89wk" title="Make the S-89 slips for this week only" onclick="exportS89For('${thursday}', undefined, this)">🧾 S-89 this week</button>` + weekS89Summary(thursday); // v81
            let h = `<div class="stu-week"><div class="stu-weekbar"><span>${dateLabel}</span><span class="stu-weekbar-r">${escHtml(md.bibleReading || '')}${wkBtn}</span></div>`;
            if (noMtg) {
                return h + `<div class="stu-empty">🚫 No meeting — ${escHtml(weekTypeText(thursday))} (set in the Schedule Editor).</div></div>`;
            }
            if (wt === 'co') h += `<div class="stu-note">🧳 Circuit overseer visit — student parts follow the workbook as usual (S-38 ¶21).</div>`;

            // 3. Pagbabasa ng Bibliya
            h += renderStudentSlot(thursday, 'bible', { title: '3. Pagbabasa ng Bibliya (4 min.)' }, 'bible', md.bibleReadingId || findPersonByName(md.bibleReadingName)?.id || '', md.bibleReadingName);

            if (parts.length === 0) {
                h += `<div class="stu-empty">No ministry parts for this week yet. Import the workbook in the <b>Schedule Editor</b> first.</div>`;
            }
            parts.forEach((part, i) => {
                const kind = getPartKind(part);
                const sid = part.studentId || findPersonByName(part.name)?.id || '';
                h += renderStudentSlot(thursday, i, part, kind, sid, part.name);
            });
            h += `</div>`;
            return h;
        }

        function renderStudentSlot(thursday, slot, part, kind, studentId, typedName) {
            const k = STUDENT_KINDS[kind] || STUDENT_KINDS.unknown;
            const slotArg = slot === 'bible' ? `'bible'` : slot;
            const clearBtn = (which, title) => `<button class="stu-x" title="${title}" onclick="clearStudentSlot('${thursday}', ${slotArg}, '${which}')">✕</button>`;
            let h = `<div class="stu-slot ${isLeaderKind(kind) ? 'stu-slot-disc' : ''}">`;
            h += `<div class="stu-slot-title">${escHtml(part.title || '(no title)')}</div>`;
            // v54: discussion-type parts (hal. 'Ano ang Sasabihin Mo?') ay elder/MS ang gumaganap — walang context
            const _wkParts = (meetingEditorData[getMeetingEditorKey(thursday)] || {}).ministryParts || [];
            const _dtl = (isLeaderKind(kind) || slot === 'bible') ? '' : partContext(thursday, _wkParts, slot);
            if (_dtl) h += `<div class="stu-detail" title="From the workbook — the context of this part">↳ ${escHtml(_dtl)}</div>`;
            if (slot === 'bible') {
                h += `<div class="stu-kind"><span class="stu-badge">Brothers only</span></div>`;
            } else {
                h += `<div class="stu-kind"><select onchange="setPartKind('${thursday}', ${slot}, this.value)">` +
                    MINISTRY_KIND_OPTIONS.map(o => `<option value="${o}" ${o === kind ? 'selected' : ''}>${escHtml(STUDENT_KINDS[o].label)}</option>`).join('') +
                    `</select>${k.brotherOnly && !isLeaderKind(kind) ? '<span class="stu-badge">Brothers only</span>' : ''}</div>`;
            }
            if (kind === 'chairman') {
                // v57: walang estudyante — ang chairman ang gaganap; walang S-89 slip
                const ch = getAssignedBrother(thursday, 'OCLM Chairman');
                return h + `<div class="stu-hint">🎤 Chairman's talk — the chairman gives this part${ch ? ` (<b>${escHtml(ch)}</b>)` : ''}. No student, no assistant, no S-89 slip.</div></div>`;
            }
            const ranked = rankStudentCandidates(thursday, kind, studentId);
            const who = kind === 'discussion' ? '— Elder/MS —' : '— Student —';
            h += `<div class="stu-picks"><select class="stu-select" onchange="assignStudent('${thursday}', ${slotArg}, this.value)">${candidateOptions(ranked, studentId, who)}</select>`;
            if (studentId || (typedName || '').trim()) h += clearBtn('student', k.assistant && slot !== 'bible' ? 'Clear this part (student and assistant)' : 'Clear this part');
            const s89One = (studentId || (typedName || '').trim()) && kind !== 'discussion' && k.student
                ? `<button class="stu-s89" title="Make the S-89 slip for this part only${k.assistant && slot !== 'bible' ? ' (student & assistant)' : ''} — replaces the old slip if the name changed" onclick="exportS89For('${thursday}', ${slotArg}, this)">🧾</button>` : '';
            if (k.assistant && slot !== 'bible') {
                const student = getPerson(studentId);
                const aid = part.assistantId || findPersonByName(part.assistant)?.id || '';
                if (student) {
                    const rA = rankAssistantCandidates(thursday, student, aid);
                    h += `<span class="amp">&</span><select class="stu-select" onchange="assignAssistant('${thursday}', ${slot}, this.value)">${candidateOptions(rA, aid, `— Assistant (${student.gender}) —`)}</select>`;
                    if (aid || (part.assistant || '').trim()) h += clearBtn('assistant', 'Clear the assistant');
                } else {
                    h += `<span class="stu-hint">Choose a student first to pick an assistant.</span>`;
                }
            }
            h += s89One + `</div>`;
            if (s89One) h += s89GivenControl(thursday, slot); // v81
            if (typedName && !studentId) {
                h += `<div class="stu-hint">Typed in the Schedule Editor: "${escHtml(typedName)}" (not matched to the roster, so it won't count in history)</div>`;
            }
            h += `</div>`;
            return h;
        }

        function renderRosterPanel() {
            const hist = buildStudentHistory();
            const today = manilaTodayISO();
            const q = normName(rosterFilter.search);
            const rows = people
                .filter(p => !q || normName(`${p.last} ${p.first}`).includes(q) || normName(`${p.first} ${p.last}`).includes(q))
                .filter(p => !rosterFilter.missingGenderOnly || !p.gender)
                .sort(rosterCompare);
            const arrow = k => rosterSort.key === k ? (rosterSort.dir === 'asc' ? ' ▲' : ' ▼') : '';
            const sortTh = (k, label) => `<th style="cursor:pointer;user-select:none" title="Sort by ${ROSTER_SORTS[k]} (click again to reverse)" onclick="setRosterSort('${k}')">${label}${arrow(k)}</th>`;
            let h = `<div class="stu-roster">
                <div class="stu-roster-tools">
                    <input id="rosterSearch" type="text" placeholder="Search…" value="${escHtml(rosterFilter.search)}" oninput="updateRosterFilter('search', this.value)">
                    <label class="stu-check"><input type="checkbox" ${rosterFilter.missingGenderOnly ? 'checked' : ''} onchange="updateRosterFilter('missingGenderOnly', this.checked)"> Missing Brother/Sister only</label>
                    <label class="stu-check">Sort by <select onchange="setRosterSortKey(this.value)">${Object.entries(ROSTER_SORTS).map(([k, l]) => `<option value="${k}" ${rosterSort.key === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
                    <button class="btn-secondary" onclick="toggleRosterSortDir()" title="Reverse the order">${rosterSort.dir === 'asc' ? 'A→Z' : 'Z→A'}</button>
                    <button class="btn-secondary" onclick="exportRoster()" title="Save the whole roster as an Excel file (backups folder)">📤 Export Roster</button>
                </div>
                <div class="stu-roster-hint">Edits here are saved in the app and included in your 💾 backup. Use 📤 Export Roster for an Excel copy.</div>
                <table class="stu-table"><thead><tr>${sortTh('first', 'First Name')}${sortTh('last', 'Last Name')}${sortTh('role', 'Role')}<th>RP</th>${sortTh('gender', 'Brother/Sister')}<th>Active</th><th>Last part (as Student)</th><th>Last role</th><th></th></tr></thead><tbody>`;
            rows.forEach(p => {
                const all = (hist[p.id] || []).filter(e => e.date <= today);
                const ls = all.find(e => e.role === 'Estudyante');
                const la = all[0];
                const fmt = e => e ? `${escHtml(STUDENT_KINDS[e.kind]?.short || e.kind)} · ${shortDate(e.date)} (${weeksAgo(e.date, today)})` : '<span class="stu-muted">—</span>';
                if (editingPersonId === p.id) { h += renderPersonEditRow(p); return; }
                h += `<tr class="${p.active === false ? 'stu-inactive' : ''}">
                    <td>${escHtml(p.first)}${p.pioneer ? ' <span class="stu-badge">RP</span>' : ''}${awayBadge(awayRangesOf(p))}${p.notes ? `<div class="stu-note">${escHtml(p.notes)}</div>` : ''}</td><td>${escHtml(p.last)}</td>
                    <td><select onchange="setPersonAtas('${p.id}', this.value)">${PERSON_ATAS.map(a => `<option ${a === p.atas ? 'selected' : ''}>${a}</option>`).join('')}</select></td>
                    <td><input type="checkbox" title="Regular Pioneer" ${p.pioneer ? 'checked' : ''} onchange="setPersonPioneer('${p.id}', this.checked)"></td>
                    <td><select onchange="setPersonGender('${p.id}', this.value)" class="${p.gender ? '' : 'stu-missing'}">
                        <option value="" ${!p.gender ? 'selected' : ''}>—</option>
                        <option value="Brother" ${p.gender === 'Brother' ? 'selected' : ''}>Brother</option>
                        <option value="Sister" ${p.gender === 'Sister' ? 'selected' : ''}>Sister</option></select></td>
                    <td><input type="checkbox" ${p.active !== false ? 'checked' : ''} onchange="setPersonActive('${p.id}', this.checked)"></td>
                    <td>${fmt(ls)}</td>
                    <td>${la ? `${escHtml(roleLabel(la.role))} · ${escHtml(STUDENT_KINDS[la.kind]?.short || la.kind)}` : '<span class="stu-muted">—</span>'}</td>
                    <td class="stu-actions"><button class="stu-x" title="Not available on some dates (e.g. away, sick)" onclick="openAwayEditor('p', '${p.id}')">🗓</button><button class="stu-x" title="Edit name / notes" onclick="startPersonEdit('${p.id}')">✏️</button><button class="stu-x" title="Moved to another congregation — remove everywhere (upcoming parts become empty, past parts stay)" onclick="removePerson('${p.id}')">🗑</button></td></tr>`;
                if (awayEditing && awayEditing.kind === 'p' && awayEditing.id === p.id) h += `<tr><td colspan="9">${renderAwayEditor('p', p.id)}</td></tr>`; // v81
            });
            h += `</tbody></table>
                <div class="stu-add">
                    <input id="newPersonFirst" placeholder="First name"><input id="newPersonLast" placeholder="Last name">
                    <select id="newPersonAtas">${PERSON_ATAS.map(a => `<option ${a === 'Publisher' ? 'selected' : ''}>${a}</option>`).join('')}</select>
                    <select id="newPersonGender"><option value="">Brother/Sister</option><option>Brother</option><option>Sister</option></select>
                    <label class="stu-check"><input type="checkbox" id="newPersonPioneer"> RP</label>
                    <input id="newPersonNotes" placeholder="Notes (optional)">
                    <button class="btn-secondary" onclick="addPersonManually()">+ Add</button>
                </div>`;
            // v76: mga lumipat ng kongregasyon — puwedeng ibalik
            const moved = movedArchive();
            if (moved.length) {
                h += `<details class="stu-moved" style="margin-top:10px"><summary style="cursor:pointer;font-weight:600">Moved away (${moved.length})</summary>
                    <table class="stu-table" style="margin-top:6px"><thead><tr><th>Name</th><th>Removed on</th><th>Upcoming parts cleared</th><th></th></tr></thead><tbody>` +
                    [...moved].sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name)).map(e =>
                        `<tr class="stu-inactive"><td>${escHtml(e.name)}</td><td>${shortDate(e.date)}</td><td>${e.cleared || 0}</td>
                         <td><button class="btn-secondary" onclick="restoreMovedAway('${e.id}')">↩ Restore</button></td></tr>`).join('') +
                    `</tbody></table></details>`;
            }
            h += `</div>`;
            return h;
        }


        // ==================== S-140 WORD EXPORT + TIMING (Hakbang 3) ====================
        // Iisang output: S-140 .docx. Ang oras ay kinukuwenta mula sa minuto sa workbook + settings.
        // Batayan: S-38 (¶20 haba ng pulong; ¶17 at ¶25 elder ang CBS conductor at chairman;
        // ¶16 elder ang Lokal na Pangangailangan; ¶19 ~1 min payo pagkatapos ng student part;
        // ¶21 dalaw ng CO; ¶22–23 walang pulong).

        const ELDER_ONLY_TYPES = ['OCLM Chairman', 'CBS'];
        const TG_MONTHS = ['', 'ENERO', 'PEBRERO', 'MARSO', 'ABRIL', 'MAYO', 'HUNYO', 'HULYO', 'AGOSTO', 'SETYEMBRE', 'OKTUBRE', 'NOBYEMBRE', 'DISYEMBRE'];
        const MEETING_MAX_MIN = 105; // 1 oras at 45 minuto, kasama ang mga awit at panalangin
        const S140_GRID = [648, 5068, 1800, 3500]; // v26: mas malapad ang pamagat para hindi na tumiklop ang "Pag-aaral ng Kongregasyon sa Bibliya" // oras | bahagi | label | pangalan (kabuuang 11016)
        let meetingSettings = { congName: 'Pansol Congregation', startTime: '18:45', openingMin: 5, middleMin: 4, closingMin: 5, counselMin: 1, msMayChair: false, anchorClosing: true, msTalkMax: 2, msLivingMin: 1, brotherPairs: 2, meetingDay: 2, meetingDayFrom: '2026-11-16' }; // v68: Martes ang pulong (simula linggo ng Nob 16, 2026)
        let msPanelOpen = false;

        function saveMeetingSettings() { localStorage.setItem('nc_meetingSettings', JSON.stringify(meetingSettings)); syncMarkDirty(); if (typeof updateAppTitle === 'function') updateAppTitle(); }
        function loadMeetingSettings() {
            try { const s = JSON.parse(localStorage.getItem('nc_meetingSettings') || '{}'); meetingSettings = { ...meetingSettings, ...s }; } catch (e) {}
            // Pangalan ng kongregasyon: kung wala pa, o kung luma pang placeholder ("New Congregation", atbp.),
            // palitan ng Pansol Congregation at i-save. Hinahawakan din nito ang dating naka-save sa localStorage.
            const cn = (meetingSettings.congName || '').trim();
            const placeholders = ['', 'new congregation', 'bagong kongregasyon', 'nc', '[pangalan ng kongregasyon]'];
            if (placeholders.includes(cn.toLowerCase())) {
                meetingSettings.congName = 'Pansol Congregation';
                saveMeetingSettings();
            }
        }
        function updateMeetingSetting(field, value) {
            if (['openingMin', 'middleMin', 'closingMin', 'counselMin', 'msTalkMax', 'msLivingMin', 'brotherPairs'].includes(field)) {
                const n = parseInt(value, 10);
                meetingSettings[field] = isNaN(n) || n < 0 ? 0 : Math.min(n, 30);
            } else if (field === 'msMayChair' || field === 'anchorClosing') {
                meetingSettings[field] = !!value;
            } else if (field === 'startTime') {
                if (/^\d{1,2}:\d{2}$/.test(value || '')) meetingSettings.startTime = value;
            } else if (field === 'meetingDay') {
                const n = parseInt(value, 10);
                meetingSettings.meetingDay = n >= 1 && n <= 6 ? n : 4;
            } else if (field === 'meetingDayFrom') {
                meetingSettings.meetingDayFrom = /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value : '';
            } else {
                meetingSettings[field] = String(value || '').trim();
            }
            saveMeetingSettings();
            render();
        }

        // --- Elder lang (S-38 ¶17, ¶25) ---
        function elderOnlyViolation(brother, type) {
            return ELDER_ONLY_TYPES.includes(type) && !!brother && getBrotherCategory(brother) !== 'Elder' && !meetingSettings.msMayChair;
        }
        // Lokal na Pangangailangan: ang Pamumuhay part ay itinatala ayon sa pagkakasunod (slot 0, 1, …),
        // kaya ang susunod na idaragdag ay pupunta sa slot = bilang ng naka-assign na.
        function isLocalNeedsTitle(title) { return /lokal na pangangailangan/i.test(title || ''); }
        // v62: bawat atas sa Living as Christians ay may sariling "slot" (0 = unang bahagi, 1 = ikalawa…), para
        //      maiwang TBA ang Lokal na Pangangailangan habang napupunan ang kabilang bahagi, at hindi umuusog ang
        //      mga pangalan kapag may inalis. Ang lumang atas na walang slot ay binibigyan ng pinakamababang bakante.
        function pamSlotMap(date) {
            const list = assignments.filter(a => a.date === date && a.type === 'Pamumuhay');
            const used = new Set(list.filter(a => Number.isInteger(a.slot)).map(a => a.slot));
            const map = new Map();
            list.forEach(a => {
                if (Number.isInteger(a.slot)) { map.set(a, a.slot); return; }
                let k = 0; while (used.has(k)) k++;
                used.add(k); map.set(a, k);
            });
            return map;
        }
        // pang-ilang Living-as-Christians na bahagi ang atas na ito sa linggo (0 = una)
        function pamIndexOf(a) { const s = pamSlotMap(a.date).get(a); return s === undefined ? -1 : s; }
        // atas sa isang slot (o null)
        function pamAssignmentAt(date, slot) {
            for (const [a, k] of pamSlotMap(date)) if (k === slot) return a;
            return null;
        }
        // susunod na slot na pupunan: ang pinapalitan (habang pumipili), o ang pinakamababang bakante na HINDI
        // Lokal na Pangangailangan; kung iyon na lang ang bakante, iyon (para sa manu-manong pagpili ng elder)
        function nextPamumuhaySlot(date) {
            const map = pamSlotMap(date);
            for (const [a, k] of map) if (a.brotherId === '__vacant__') return k;
            const taken = new Set(map.values());
            const count = livingSlotCount(date);
            let firstFree = -1;
            for (let k = 0; k < count; k++) {
                if (taken.has(k)) continue;
                if (!isLocalNeedsSlot(date, k)) return k;
                if (firstFree < 0) firstFree = k;
            }
            if (firstFree >= 0) return firstFree; // Lokal na Pangangailangan na lang ang bakante
            let k = count; while (taken.has(k)) k++;
            return k; // dagdag na bahagi
        }
        // bakanteng slot na puwedeng i-auto-assign (hindi Lokal na Pangangailangan), o -1
        function nextAutoLivingSlot(date) {
            const taken = new Set(pamSlotMap(date).values());
            for (let k = 0; k < livingSlotCount(date); k++) if (!taken.has(k) && !isLocalNeedsSlot(date, k)) return k;
            return -1;
        }
        // lagyan ng slot ang lahat ng lumang atas sa Living as Christians (para hindi umusog kapag may inalis)
        function ensurePamSlots() {
            let n = 0;
            const dates = [...new Set(assignments.filter(a => a.type === 'Pamumuhay' && !Number.isInteger(a.slot)).map(a => a.date))];
            dates.forEach(d => { for (const [a, k] of pamSlotMap(d)) if (!Number.isInteger(a.slot)) { a.slot = k; n++; } });
            return n;
        }
        // v59: bahaging wala pang 15 minuto (hal. 5, 7, 10 min) — bukas sa MS at hindi binibilang sa "isang beses bawat buwan"
        function isShortLivingSlot(date, idx) {
            const md = meetingEditorData[getMeetingEditorKey(date)] || {};
            const m = titleMinutes(md['pamumuhayTitle' + idx]);
            return m !== null && m < 15;
        }
        // v58: ilang Living-as-Christians na bahagi ang nasa workbook ng linggong ito (kahit 1)
        function livingSlotCount(date) {
            const md = meetingEditorData[getMeetingEditorKey(date)] || {};
            let n = 0;
            for (let i = 0; i < 6; i++) if (md['pamumuhayTitle' + i]) n = i + 1;
            const wb = (typeof WB_WEEKS !== 'undefined' && WB_WEEKS[date]) ? (WB_WEEKS[date].l || []).length : 0; // v61
            return Math.max(1, n, wb);
        }
        function isLocalNeedsSlot(date, slotIdx) {
            const md = meetingEditorData[getMeetingEditorKey(date)] || {};
            return isLocalNeedsTitle(md['pamumuhayTitle' + slotIdx]);
        }
        // v58: Living-as-Christians na bahagi na sinasabi ng workbook na elder ang gaganap
        // (hal. "Pagtalakay ng isang elder", "Pahayag ng tagapangasiwa sa paglilingkod")
        function livingDetailFor(date, idx) {
            const md = meetingEditorData[getMeetingEditorKey(date)] || {};
            const t = md['pamumuhayTitle' + idx];
            return t ? wbDetailFor(date, 'living|' + t) : '';
        }
        function isLivingElderOnlySlot(date, idx) { return /\belder\b|tagapangasiwa/i.test(livingDetailFor(date, idx)); }
        function isElderLivingSlot(date, idx) { return isLocalNeedsSlot(date, idx) || isLivingElderOnlySlot(date, idx); }
        function requiresElder(date, type) {
            if (ELDER_ONLY_TYPES.includes(type)) return !meetingSettings.msMayChair;
            // S-38 ¶16: ang lokal na pangangailangan ay dapat gampanan ng elder (walang eksepsiyon para sa MS)
            if (type === 'Pamumuhay' && date) return isElderLivingSlot(date, nextPamumuhaySlot(date));
            return false;
        }
        function confirmElderOnly(brotherId, type, date) {
            const b = brothers.find(x => x.id === brotherId);
            if (!b || getBrotherCategory(b) === 'Elder' || !requiresElder(date, type)) return true;
            if (type === 'Pamumuhay') {
                const why = isLocalNeedsSlot(date, nextPamumuhaySlot(date))
                    ? 'According to the S-38, Local Needs (Lokal na Pangangailangan) must be handled by an elder.'
                    : 'The workbook says this Living as Christians part is given by an elder.';
                return confirm(`${why}\n\n${b.name} is ${getBrotherCategory(b)}. Assign anyway?`);
            }
            const role = type === 'CBS' ? 'conductor of the Congregation Bible Study' : 'chairman of the meeting';
            return confirm(`According to the S-38, the ${role} should be an elder. A ministerial servant may be used only when the number of elders is limited.\n\n${b.name} is ${getBrotherCategory(b)}. Assign anyway?`);
        }
        function getAssignedBrotherObjs(date, type) {
            return assignments.filter(a => a.date === date && a.type === type)
                .map(a => brothers.find(b => b.id === a.brotherId)).filter(Boolean);
        }

        // --- Oras ---
        function parseStartMin(hhmm) {
            const m = (hhmm || '18:45').match(/^(\d{1,2}):(\d{2})$/);
            return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : 18 * 60 + 45;
        }
        function fmtClock(totalMin) {
            let h = Math.floor(totalMin / 60) % 24;
            const m = totalMin % 60;
            h = h % 12 || 12;
            return `${h}:${String(m).padStart(2, '0')}`;
        }
        function fmtDuration(min) { return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`; }
        function titleMinutes(title) {
            const m = (title || '').match(/\((\d+)\s*min\.?\)/i);
            return m ? parseInt(m[1], 10) : null;
        }
        function titleText(title) {
            return (title || '').replace(/^\s*\d+\.\s*/, '').replace(/\s*\(\d+\s*min\.?\)\s*/i, ' ').replace(/\s+/g, ' ').trim();
        }
        function pairNames(a, b) {
            if (!a && !b) return '';
            return `${a || '—'} / ${b || '—'}`;
        }

        // --- Modelo ng isang linggo: mga hilera + oras + mga paalala ---
        function buildWeekModel(thursday) {
            const md = meetingEditorData[getMeetingEditorKey(thursday)] || {};
            const s = meetingSettings;
            const d = new Date(thursday + 'T12:00:00+08:00');
            const model = {
                thursday,
                dateLabel: s140WeekLabel(thursday), // v26: "NOBYEMBRE 2-8" gaya ng workbook
                bible: (md.bibleReading || '').toUpperCase(),
                type: getWeekType(thursday) || 'normal',
                noMeeting: isNoMeetingWeek(thursday),
                reasonTG: [WEEK_TYPES[getWeekType(thursday)].tg, md.noMeetingReason].filter(Boolean).join(' — '),
                reason: md.noMeetingReason || '',
                chairman: getAssignedBrother(thursday, 'OCLM Chairman'),
                rows: [], warnings: [],
                start: parseStartMin(s.startTime), end: null,
                ministryMin: 0, livingMin: 0, missingNames: 0, tbaLocalNeeds: 0
            };
            if (model.noMeeting) { model.end = model.start; return model; }

            let t = model.start;
            const push = (sec, row, minutes) => { row.sec = sec; row.time = fmtClock(t); model.rows.push(row); t += minutes; };
            const song = n => `Awit ${n || ''}`.trim();

            // Pambungad
            push('open', { text: song(md.openingSong), label: 'Panalangin:', names: getAssignedBrother(thursday, 'Opening Prayer'), ed: { t: 'song', f: 'openingSong' } }, s.openingMin);
            push('open', { text: 'Pambungad na Komento', dispMin: 1 }, 1);

            // Kayamanan
            const p1m = titleMinutes(md.part1Title) ?? 10;
            push('kayaman', { num: 1, text: titleText(md.part1Title) || '[Pamagat]', dispMin: p1m, names: getAssignedBrother(thursday, '10 mins talk'), ed: { t: 'part1' } }, p1m);
            push('kayaman', { num: 2, text: 'Espirituwal na Hiyas', dispMin: 10, names: getAssignedBrother(thursday, 'Espiritual na Hiyas') }, 10);
            push('kayaman', { num: 3, text: 'Pagbabasa ng Bibliya', dispMin: 4, label: 'Estudyante:', names: md.bibleReadingName || '', ed: { t: 'bible' } }, 4 + s.counselMin);

            // Maging Mahusay sa Ministeryo
            let num = 4;
            const mStart = t;
            (md.ministryParts || []).forEach((part, mi) => {
                const kind = getPartKind(part);
                const k = STUDENT_KINDS[kind] || STUDENT_KINDS.unknown;
                let m = titleMinutes(part.title);
                if (m === null) { model.warnings.push(`#${num}: no minutes in the title`); m = 0; }
                const label = isLeaderKind(kind) ? '' : (k.assistant ? 'Estudyante/Assistant:' : 'Estudyante:');
                const isChair = kind === 'chairman';
                const names = isChair ? (model.chairman || '') : (k.assistant ? pairNames(part.name, part.assistant) : (part.name || ''));
                push('ministry', { num, text: titleText(part.title) || '[Pamagat]', dispMin: m || null, label, names, pair: k.assistant, chairPart: isChair, ed: { t: 'ministry', i: mi } }, m + (k.student ? s.counselMin : 0));
                num++;
            });
            model.ministryMin = t - mStart;

            // Pamumuhay Bilang Kristiyano
            push('living', { text: song(md.middleSong), ed: { t: 'song', f: 'middleSong' } }, s.middleMin);
            // v62: ayon sa slot ng atas (hindi sa pagkakasunod ng pagkakalagay)
            const livBros = [];
            for (const [a, k] of pamSlotMap(thursday)) livBros[k] = brothers.find(b => b.id === a.brotherId) || null;
            let titleCount = 0;
            for (let i = 0; i < 6; i++) if (md['pamumuhayTitle' + i]) titleCount = i + 1;
            const living = [];
            for (let i = 0; i < Math.max(titleCount, livBros.length, 1); i++) {
                // v67: kapag walang brother sa slot, ang malayang text (hal. "Update ng Lupong Tagapamahala") ang ipinapakita
                living.push({ title: md['pamumuhayTitle' + i] || '', name: livBros[i]?.name || String(md['pamumuhayName' + i] || '').trim(), bro: livBros[i] || null, ed: { t: 'living', i } });
            }
            (md.livingParts || []).forEach((p, i) => living.push({ title: p.title || '', name: p.name || '', bro: null, ed: { t: 'livingExtra', i } }));
            const known = living.reduce((acc, p) => acc + (titleMinutes(p.title) || 0), 0);
            const unknown = living.filter(p => titleMinutes(p.title) === null).length;
            const lStart = t;
            living.forEach(p => {
                let m = titleMinutes(p.title);
                if (m === null) {
                    m = Math.max(0, Math.floor((15 - known) / unknown));
                    model.warnings.push(`#${num}: no minutes${titleText(p.title) && titleText(p.title) !== 'Pamumuhay' ? '' : ' or title'} (used ${m} min)`);
                }
                if (isLocalNeedsTitle(p.title) && p.bro && getBrotherCategory(p.bro) !== 'Elder') {
                    model.warnings.push(`#${num} Local Needs: ${p.bro.name} is ${getBrotherCategory(p.bro)} (S-38: elder only)`);
                }
                const txt = titleText(p.title);
                // v25: Lokal na Pangangailangan na wala pang gaganap → "TBA" (pinag-uusapan pa ng mga elder)
                const tba = isLocalNeedsTitle(p.title) && !String(p.name || '').trim();
                if (tba) model.tbaLocalNeeds++;
                push('living', { num, text: txt && txt !== 'Pamumuhay' ? txt : '[Pamagat]', dispMin: m, names: tba ? 'TBA' : p.name, ed: p.ed }, m);
                num++;
            });
            model.livingMin = t - lStart;

            const closingPrayer = getAssignedBrother(thursday, 'Closing prayer');
            // v8: ang natitirang minuto (hanggang 1:45) ay napupunta sa Pangwakas na Komento — para sa mga patalastas
            // at liham na babasahin (S-38 ¶18) — kaya ang panghuling Awit + Panalangin ay laging huling ${closingMin} minuto.
            const afterClosing = (model.type === 'co' ? 30 : 0) + s.closingMin;
            const beforeClosing = (t - model.start) + (model.type === 'co' ? 0 : 30);
            model.buffer = s.anchorClosing ? Math.max(0, MEETING_MAX_MIN - (beforeClosing + 3 + afterClosing)) : 0;
            if (model.type === 'co') {
                push('living', { text: 'Pangwakas na Komento', dispMin: 3 }, 3 + model.buffer);
                push('living', { num, text: 'Pahayag sa Paglilingkod', dispMin: 30, names: md.coName || 'Tagapangasiwa ng Sirkito' }, 30);
                push('living', { text: 'Awit (pipiliin ng tagapangasiwa ng sirkito)', label: 'Panalangin:', names: closingPrayer }, s.closingMin);
            } else {
                push('living', { num, text: 'Pag-aaral ng Kongregasyon sa Bibliya', dispMin: 30, label: 'Konduktor/Tagabasa:',
                    names: pairNames(getAssignedBrother(thursday, 'CBS'), getAssignedBrother(thursday, 'CBS Reader')), pair: true }, 30);
                push('living', { text: 'Pangwakas na Komento', dispMin: 3 }, 3 + model.buffer);
                push('living', { text: song(md.closingSong), label: 'Panalangin:', names: closingPrayer, ed: { t: 'song', f: 'closingSong' } }, s.closingMin);
            }
            model.end = t;

            // Mga paalala
            const dur = model.end - model.start;
            if (dur > MEETING_MAX_MIN) model.warnings.push(`Runs over 1:45 — ${fmtDuration(dur)} (ends ${fmtClock(model.end)})`);
            if (model.ministryMin > 15) model.warnings.push(`Apply Yourself: ${model.ministryMin} min incl. counsel (S-38: 15 min)`);
            if (!unknown && model.livingMin !== 15) model.warnings.push(`Living as Christians: ${model.livingMin} min (S-38: 15 min)`);
            const ch = getAssignedBrotherObjs(thursday, 'OCLM Chairman')[0];
            if (ch && elderOnlyViolation(ch, 'OCLM Chairman')) model.warnings.push(`Chairman: ${ch.name} is ${getBrotherCategory(ch)} (S-38: elder)`);
            const cb = getAssignedBrotherObjs(thursday, 'CBS')[0];
            if (model.type !== 'co' && cb && elderOnlyViolation(cb, 'CBS')) model.warnings.push(`CBS conductor: ${cb.name} is ${getBrotherCategory(cb)} (S-38: elder)`);
            model.missingNames = (model.chairman ? 0 : 1) +
                model.rows.filter(r => 'names' in r && !r.chairPart && (!String(r.names || '').trim() || String(r.names).includes('—'))).length;
            return model;
        }

        // --- Schedule Editor: settings, uri ng linggo, at buod ng oras ---
        function renderMeetingSettingsPanel() {
            const el = document.getElementById('meetingSettingsPanel');
            if (!el) return;
            const s = meetingSettings;
            const num = (field, label) => `<label class="ms-field">${label}<input type="number" min="0" max="30" value="${s[field]}" onchange="updateMeetingSetting('${field}', this.value)"></label>`;
            el.innerHTML = `<details class="ms-panel" ${msPanelOpen ? 'open' : ''} ontoggle="msPanelOpen = this.open">
                <summary>⚙️ Meeting & S-140 settings</summary>
                <div class="ms-grid">
                    <label class="ms-field ms-wide">Congregation name<input type="text" value="${escHtml(s.congName)}" placeholder="(no name yet)" onchange="updateMeetingSetting('congName', this.value)"></label>
                    <label class="ms-field">Midweek meeting day<select onchange="updateMeetingSetting('meetingDay', this.value)">${[1, 2, 3, 4, 5, 6].map(d => `<option value="${d}" ${Number(s.meetingDay) === d ? 'selected' : ''}>${MEETING_DAY_NAMES[d]}</option>`).join('')}</select></label>
                    <label class="ms-field">…starting the week of<input type="date" value="${escHtml(s.meetingDayFrom || '')}" onchange="updateMeetingSetting('meetingDayFrom', this.value)" title="Weeks before this keep Thursday (the old meeting day). Leave blank to use the new day for every week."></label>
                    <label class="ms-field">Meeting start time<input type="time" value="${escHtml(s.startTime)}" onchange="updateMeetingSetting('startTime', this.value)"></label>
                    ${num('openingMin', 'Opening song + prayer (min)')}
                    ${num('middleMin', 'Middle song (min)')}
                    ${num('closingMin', 'Closing song + prayer (min)')}
                    ${num('counselMin', 'Counsel after each student part (min)')}
                    <label class="ms-check ms-wide"><input type="checkbox" ${s.anchorClosing ? 'checked' : ''} onchange="updateMeetingSetting('anchorClosing', this.checked)">
                        Keep the closing song + prayer for the last ${s.closingMin} minutes of the 1:45 — any spare minutes go to the closing comments (announcements, letters)</label>
                    ${num('msTalkMax', 'MS: 10-min talks per month (auto-assign aims for this; never back-to-back)')}
                    ${num('msLivingMin', 'MS: 15-min Living as Christians parts per month (shorter parts are open to MS)')}
                    ${num('brotherPairs', 'Brother pairs in Apply Yourself per month (Students auto-assign)')}
                    <label class="ms-check ms-wide"><input type="checkbox" ${s.msMayChair ? 'checked' : ''} onchange="updateMeetingSetting('msMayChair', this.checked)">
                        Limited number of elders: allow ministerial servants as Chairman and CBS conductor (S-38 ¶17, ¶25)</label>
                    <div class="ms-wide" style="margin-top:4px;border-top:1px solid #e5e7eb;padding-top:8px;">
                        <button class="btn-secondary text-sm" onclick="resetAcceptedWarnings()">↩ Reset accepted warnings (${acceptedWarningCount()})</button>
                        <span style="color:#6b7280;font-size:12px;margin-left:6px;">Brings back every consecutive / repeat-part / MS-training warning you closed, so you can review them again.</span>
                    </div>
                </div>
            </details>`;
        }
        function renderWeekTypeControls(thursday) {
            const t = getWeekType(thursday);
            const opts = Object.keys(WEEK_TYPES).map(v => `<option value="${v || 'normal'}" ${t === v ? 'selected' : ''}>${WEEK_TYPES[v].label}</option>`).join('');
            let h = `<div class="week-type-row ${t ? 'wt-special' : ''}"><label>Week type: <select onchange="setWeekType('${thursday}', this.value)">${opts}</select></label>`;
            if (t === 'co') {
                h += `<input type="text" class="pdf-editor-input" style="width:200px;" value="${escHtml(getMeetingField(thursday, 'coName', ''))}" onchange="updateMeetingField('${thursday}', 'coName', this.value); render();" placeholder="Circuit overseer's name">`;
            } else if (WEEK_TYPES[t].noMeeting) {
                h += `<input type="text" class="pdf-editor-input" style="width:240px;" value="${escHtml(getMeetingField(thursday, 'noMeetingReason', ''))}" onchange="updateMeetingField('${thursday}', 'noMeetingReason', this.value); render();" placeholder="Note (optional), e.g. venue">`;
            }
            return h + `</div>`;
        }
        function setWeekType(thursday, value) {
            applyWeekType(thursday, value === 'normal' ? '' : value, null);
        }
        function renderWeekTimingSummary(thursday) {
            const m = buildWeekModel(thursday);
            if (m.noMeeting) {
                return `<div class="week-timing">🚫 No meeting — ${escHtml(weekTypeText(thursday))}. The S-140 will show “WALANG PULONG${m.reasonTG ? ' — ' + escHtml(m.reasonTG.toUpperCase()) : ''}”.</div>`;
            }
            const dur = m.end - m.start;
            const ok = m.warnings.length === 0;
            let h = `<div class="week-timing ${ok ? 'ok' : 'warn'}">⏱ ${fmtClock(m.start)} → <b>${fmtClock(m.end)}</b> (${fmtDuration(dur)})` +
                ` · Apply Yourself ${m.ministryMin} min · Living as Christians ${m.livingMin} min${ok ? ' ✓' : ''}`;
            if (m.buffer) h += ` · Closing comments ${3 + m.buffer} min (3 + ${m.buffer} for announcements)`;
            if (m.type === 'co') h += ` · 🧳 CO visit`;
            if (m.missingNames) h += ` · <span class="wt-muted">${m.missingNames} still without a name</span>`;
            if (!ok) h += `<ul>${m.warnings.map(w => `<li>⚠ ${escHtml(w)}</li>`).join('')}</ul>`;
            return h + `</div>`;
        }

        // --- Word XML ---
        const S140_LANG = '<w:lang w:val="af-ZA"/>';
        function xmlEsc(s) {
            return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        }
        function wRun(text, o = {}) {
            if (text === '' || text === null || text === undefined) return '';
            let rpr = '';
            if (o.major) rpr += '<w:rFonts w:asciiTheme="majorHAnsi" w:hAnsiTheme="majorHAnsi"/>';
            if (o.b) rpr += '<w:b/>';
            if (o.color) rpr += `<w:color w:val="${o.color}"/>`;
            if (o.sz) rpr += `<w:sz w:val="${o.sz}"/><w:szCs w:val="${o.sz}"/>`;
            return `<w:r><w:rPr>${rpr}${S140_LANG}</w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r>`;
        }
        function wPara(runs, o = {}) {
            let ppr = '';
            if (o.spacing) ppr += o.spacing;
            if (o.jc) ppr += `<w:jc w:val="${o.jc}"/>`;
            return `<w:p><w:pPr>${ppr}<w:rPr>${S140_LANG}</w:rPr></w:pPr>${runs || ''}</w:p>`;
        }
        function wCell(width, content, o = {}) {
            let pr = `<w:tcW w:w="${width}" w:type="dxa"/>`;
            if (o.span > 1) pr += `<w:gridSpan w:val="${o.span}"/>`;
            if (o.borderBottom) pr += '<w:tcBorders><w:bottom w:val="thinThickSmallGap" w:sz="18" w:space="0" w:color="575A5D"/></w:tcBorders>';
            if (o.fill) pr += `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>`;
            pr += `<w:vAlign w:val="${o.valign || 'center'}"/>`;
            return `<w:tc><w:tcPr>${pr}</w:tcPr>${content || wPara('')}</w:tc>`;
        }
        function wRow(cells) { return `<w:tr><w:trPr><w:trHeight w:val="${S140_SP.row}"/></w:trPr>${cells}</w:tr>`; }
        function wTable(grid, rows, headerBorder) {
            const borders = headerBorder
                ? '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="thinThickSmallGap" w:sz="18" w:space="0" w:color="A6A6A6"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>'
                : '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>';
            return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/>${borders}` +
                `<w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>` +
                `<w:tblGrid>${grid.map(g => `<w:gridCol w:w="${g}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`;
        }
        function wSpacer(sz) {
            return `<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:rPr><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>${S140_LANG}</w:rPr></w:pPr></w:p>`;
        }
        function wPageBreak() {
            return `<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/>${S140_LANG}</w:rPr></w:pPr><w:r><w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr><w:br w:type="page"/></w:r></w:p>`;
        }

        function s140PageHeader() {
            const name = meetingSettings.congName ? meetingSettings.congName.toUpperCase() : '[PANGALAN NG KONGREGASYON]';
            const sp = '<w:spacing w:after="60"/>';
            return wTable([3618, 7398], wRow(
                wCell(3618, wPara(wRun(name, { b: 1 }), { spacing: sp }), { borderBottom: 1, valign: 'bottom' }) +
                wCell(7398, wPara(wRun('Iskedyul ng Pulong sa Gitnang Sanlinggo', { major: 1, b: 1, sz: 36 }), { spacing: sp, jc: 'right' }), { borderBottom: 1, valign: 'bottom' })
            ), true);
        }
        function s140PartRow(r) {
            const [g0, g1, g2, g3] = S140_GRID;
            const time = wCell(g0, wPara(wRun(r.time, { b: 1, color: '575A5D', sz: 18 })));
            const titleRuns = wRun(`${r.num ? r.num + '. ' : ''}${r.text}`) + (r.dispMin ? wRun('\u2002', { sz: 24 }) + wRun(`(${r.dispMin} min.)`) : '');
            const hasNames = 'names' in r;
            const nameCell = hasNames ? wCell(g3, wPara(wRun(r.names || '', r.pair ? { sz: 20 } : {}))) : '';
            if (r.label) {
                return wRow(time + wCell(g1, wPara(titleRuns)) +
                    wCell(g2, wPara(wRun(r.label, { b: 1, color: '575A5D', sz: 16 }), { jc: 'right' })) + nameCell);
            }
            // v35: para pare-pareho ang hati ng mahahabang title sa lahat ng bahagi,
            // ang title ay nasa g1 lang (gaya ng mga may label), at ang pangalan ay sa g2+g3.
            // Kaya ang mahabang Pamumuhay/10-min/Gems title ay nag-2 lines din, hindi umaabot pakanan nang mag-isa.
            // v36: title sa g1 (kaya nag-2 lines sa loob ng box), g2 blangko, pangalan nasa g3 — pantay sa lahat ng pangalan (gaya ng mga may label)
            if (hasNames) return wRow(time + wCell(g1, wPara(titleRuns)) + wCell(g2, wPara('')) + nameCell);
            return wRow(time + wCell(g1 + g2 + g3, wPara(titleRuns), { span: 3 }));
        }
        function s140SectionTable(title, fill, rows) {
            const [g0, g1, g2, g3] = S140_GRID;
            const header = wRow(
                wCell(g0 + g1, wPara(wRun(title, { b: 1, color: 'FFFFFF', sz: 20 }), { spacing: `<w:spacing w:before="${S140_SP.hdrPad}" w:after="${S140_SP.hdrPad}"/>` }), { span: 2, fill }) +
                wCell(g2 + g3, wPara(''), { span: 2 })
            );
            return wTable(S140_GRID, header + rows.map(s140PartRow).join(''));
        }
        function s140WeekXml(m) {
            const [g0, g1, g2, g3] = S140_GRID;
            const dateRuns = wRun(m.dateLabel, { b: 1 }) + (m.bible ? wRun(' | ', { b: 1 }) + wRun(m.bible, { b: 1 }) : '');
            if (m.noMeeting) {
                const top = wTable([g0 + g1, g2 + g3], wRow(wCell(g0 + g1, wPara(dateRuns), { valign: 'bottom' }) + wCell(g2 + g3, wPara(''))));
                const msg = `WALANG PULONG${m.reasonTG ? ' — ' + m.reasonTG.toUpperCase() : ''}`;
                const body = wTable([g0 + g1 + g2 + g3], wRow(wCell(g0 + g1 + g2 + g3, wPara(wRun(msg, { b: 1, color: '575A5D', sz: 20 }),
                    { spacing: '<w:spacing w:before="120" w:after="120"/>', jc: 'center' }), { fill: 'EDEDED' })));
                return top + wSpacer(12) + body;
            }
            const top = wTable([g0 + g1, g2, g3], wRow(
                wCell(g0 + g1, wPara(dateRuns + (m.type === 'co' ? wRun('  ·  DALAW NG TAGAPANGASIWA NG SIRKITO', { b: 1, color: '7E0024', sz: 16 }) : '')), { valign: 'bottom' }) +
                wCell(g2, wPara(wRun('Chairman:', { b: 1, color: '575A5D', sz: 16 }), { jc: 'right' })) +
                wCell(g3, wPara(wRun(m.chairman || '')))
            ));
            const sec = name => m.rows.filter(r => r.sec === name);
            const g = S140_SP.sec;
            return top + wSpacer(g) +
                wTable(S140_GRID, sec('open').map(s140PartRow).join('')) + wSpacer(g) +
                s140SectionTable('KAYAMANAN MULA SA SALITA NG DIYOS', '575A5D', sec('kayaman')) + wSpacer(g) +
                s140SectionTable('MAGING MAHUSAY SA MINISTERYO', 'BE8900', sec('ministry')) + wSpacer(g) +
                s140SectionTable('PAMUMUHAY BILANG KRISTIYANO', '7E0024', sec('living'));
        }
        // v34: opsyonal na linya sa pagitan ng mga linggo sa S-140 PDF (mas madaling makita kung saan nagsisimula ang susunod)
        let S140_WEEK_SEP = 'dashed'; // 'none' | 'hair' | 'rule' | 'thinthick' | 'accent' | 'dashed' | 'dashaccent'
        const S140_SEP_STYLES = {
            none:      null,
            hair:      { val: 'single', sz: 6,  color: 'D1D5DB' },
            rule:      { val: 'single', sz: 10, color: '9CA3AF' },
            thinthick: { val: 'thinThickSmallGap', sz: 18, color: 'A6A6A6' },
            accent:    { val: 'single', sz: 10, color: '7E0024' },
            dashed:    { val: 'dashed', sz: 10, color: '9CA3AF' },
            dashaccent:{ val: 'dashed', sz: 10, color: '7E0024' }
        };
        function s140SeparatorXml() {
            const st = S140_SEP_STYLES[S140_WEEK_SEP];
            if (!st) return wSpacer(S140_SP.week);
            const half = Math.max(8, Math.round(S140_SP.week * 0.46));
            const grid = S140_GRID.reduce((a, b) => a + b, 0);
            const sep = `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/>` +
                `<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>` +
                `<w:tblLook w:val="04A0"/></w:tblPr><w:tblGrid><w:gridCol w:w="${grid}"/></w:tblGrid>` +
                `<w:tr><w:trPr><w:trHeight w:val="20"/></w:trPr>` +
                `<w:tc><w:tcPr><w:tcW w:w="${grid}" w:type="dxa"/>` +
                `<w:tcBorders><w:bottom w:val="${st.val}" w:sz="${st.sz}" w:space="0" w:color="${st.color}"/></w:tcBorders>` +
                `<w:vAlign w:val="center"/></w:tcPr>` +
                `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/>${S140_LANG}</w:rPr></w:pPr></w:p>` +
                `</w:tc></w:tr></w:tbl>`;
            return wSpacer(half) + sep + wSpacer(half);
        }
        function buildS140BodyXml(thursdays, spForce) {
            let xml = '';
            const models = thursdays.map(buildWeekModel);
            // v26: iisang luwag para sa buong buwan (pare-pareho ang itsura) — ang pinakamaluwag na kasya
            // pa rin ang 2 linggo sa bawat pahina
            const pages = [];
            for (let i = 0; i < models.length; i += 2) pages.push(models.slice(i, i + 2));
            const fits = pages.map(s140FitSpacing);
            S140_SP = spForce ? { ...spForce } : fits.reduce((a, b) => (b.row < a.row ? b : a), fits[0] || { ...S140_SP_MIN });
            for (let i = 0; i < models.length; i += 2) {
                const pageModels = models.slice(i, i + 2);
                if (i > 0) xml += wPageBreak();
                xml += s140PageHeader() + wSpacer(S140_SP.sec);
                pageModels.forEach((m, k) => {
                    if (k > 0) xml += s140SeparatorXml();
                    xml += s140WeekXml(m);
                });
            }
            S140_SP = { ...S140_SP_MIN };
            return xml + wSpacer(12);
        }

        // v26: linggo (Lunes–Linggo) sa anyo ng workbook: "NOBYEMBRE 2-8", "NOBYEMBRE 30–DISYEMBRE 6",
        //      "DISYEMBRE 28, 2026–ENERO 3, 2027"
        function s140WeekLabel(thursday) {
            const mon = new Date(new Date(thursday + 'T12:00:00+08:00').getTime() - 3 * 86400000);
            const sun = new Date(mon.getTime() + 6 * 86400000);
            const M = d => TG_MONTHS[d.getMonth() + 1];
            if (mon.getFullYear() !== sun.getFullYear())
                return `${M(mon)} ${mon.getDate()}, ${mon.getFullYear()}\u2013${M(sun)} ${sun.getDate()}, ${sun.getFullYear()}`;
            if (mon.getMonth() !== sun.getMonth()) return `${M(mon)} ${mon.getDate()}\u2013${M(sun)} ${sun.getDate()}`;
            return `${M(mon)} ${mon.getDate()}-${sun.getDate()}`;
        }

        // ==================== v26: S-140 spacing (luwag) ====================
        // MIN = dating sukat (masikip pero laging kasya). MAX = pinakamaluwag. Pinipili ang pinakamalapit sa MAX na kasya.
        const S140_SP_MIN = { row: 288, sec: 12, week: 36, hdrPad: 20 };
        const S140_SP_MAX = { row: 380, sec: 22, week: 60, hdrPad: 60 };
        // Letter 15840 − itaas 432 − footer ~964 = 14444 twips. Ang tantiya sa ibaba ay ~700–1000 mas mataas kaysa
        // sa sukat gamit ang tunay na font, kaya 14650 dito ≈ 13.7–13.9k talaga (may ~500 palugit).
        const S140_PAGE_BUDGET = 14650;
        let S140_SP = { ...S140_SP_MIN };
        function s140Lerp(s) {
            const o = {};
            Object.keys(S140_SP_MIN).forEach(k => { o[k] = Math.round(S140_SP_MIN[k] + (S140_SP_MAX[k] - S140_SP_MIN[k]) * s); });
            return o;
        }
        function s140LineH(sz) { return sz / 2 * 1.22 * 20; }
        function s140TextLines(text, sz, bold, width) {
            const w = String(text || '').length * (sz / 2) * 20 * 0.47 * (bold ? 1.08 : 1);
            return Math.max(1, Math.ceil(w / Math.max(200, width - 216)));
        }
        function s140RowH(r, sp) {
            const [g0, g1, g2, g3] = S140_GRID;
            const title = `${r.num ? r.num + '. ' : ''}${r.text || ''}${r.dispMin ? ` (${r.dispMin} min.)` : ''}`;
            // v35: tumugma sa aktuwal na layout — title=g1 kapag may pangalan O may label; buong lapad lang kapag wala
            const tW = ('names' in r || r.label) ? g1 : g1 + g2 + g3;
            let lines = s140TextLines(title, 22, false, tW);
            if ('names' in r) lines = Math.max(lines, s140TextLines(r.names, r.pair ? 20 : 22, false, g3));
            return Math.max(sp.row, lines * s140LineH(22));
        }
        function s140WeekHeight(m, sp) {
            const top = Math.max(sp.row, s140LineH(22));
            if (m.noMeeting) return top + s140LineH(12) + Math.max(sp.row, 240 + s140LineH(20));
            const hdr = Math.max(sp.row, 2 * sp.hdrPad + s140LineH(20));
            const rows = m.rows.reduce((a, r) => a + s140RowH(r, sp), 0);
            return top + 4 * s140LineH(sp.sec) + 3 * hdr + rows;
        }
        function s140PageHeight(models, sp) {
            const header = Math.max(sp.row, s140LineH(36) + 60);
            return header + s140LineH(sp.sec) + models.reduce((a, m) => a + s140WeekHeight(m, sp), 0) +
                (models.length > 1 ? s140LineH(sp.week) : 0) + s140LineH(12);
        }
        function s140FitSpacing(models) {
            for (let k = 20; k > 0; k--) { const s = k / 20;
                const sp = s140Lerp(s);
                if (s140PageHeight(models, sp) <= S140_PAGE_BUDGET) return sp;
            }
            return { ...S140_SP_MIN };
        }
        async function exportS140Pdf() {
            loadMeetingEditorData();
            const [year, month] = document.getElementById('monthSelect').value.split('-').map(Number);
            const thursdays = getThursdaysForMonthByWeekStart(year, month);
            if (thursdays.length === 0) { alert('There are no Thursdays in this month.'); return; }
            await prepSaveFolder('schedule'); // v71: bago ang tanong at ang paggawa ng PDF
            const issues = [];
            thursdays.map(buildWeekModel).forEach(m => {
                m.warnings.forEach(w => issues.push(`${shortDate(m.thursday)}: ${w}`));
                if (!m.noMeeting && m.missingNames) issues.push(`${shortDate(m.thursday)}: ${m.missingNames} part(s) still have no name`);
            });
            if (issues.length) {
                const list = issues.slice(0, 12).join('\n• ') + (issues.length > 12 ? `\n• …and ${issues.length - 12} more` : '');
                if (!confirm(`${issues.length} reminder(s) before exporting:\n\n• ${list}\n\nExport anyway?`)) return;
            }
            try {
                const bytes = await buildS140Pdf(year, month);
                const blob = new Blob([bytes], { type: 'application/pdf' });
                const monthName = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][month];
                const name = `S-140 ${monthName} ${year}.pdf`;
                // v56: folder ng TAON lang, hal. schedule\2026\S-140 November 2026.pdf (kita na ang buwan sa pangalan)
                const res = await saveManyToSchedulePath([String(year)], [{ name, blob }]);
                const where = res.where;
                const tbaWeeks = thursdays.map(buildWeekModel).filter(m => !m.noMeeting && m.tbaLocalNeeds).map(m => shortDate(m.thursday));
                alert((where === 'folder' ? `Saved ${name} to the "${res.folder}" folder!` : `Downloaded ${name} (it went to your Downloads folder).`) +
                    (tbaWeeks.length ? `\n\nLocal Needs shown as "TBA" (no one assigned yet): ${tbaWeeks.join(', ')}.\nExport again once the elders decide.` : ''));
            } catch (e) {
                alert('Error exporting the S-140: ' + e.message);
            }
        }


        // ==================== v4: English UI helpers, special weeks, student auto-assign ====================
        const TYPE_LABELS = { 'Espiritual na Hiyas': 'Spiritual Gems', 'Pamumuhay': 'Living as Christians', 'CBS': 'CBS Conductor', 'Closing prayer': 'Closing Prayer' };
        function typeLabel(t) { return TYPE_LABELS[t] || t; }
        function roleLabel(r) { return r === 'Estudyante' ? 'Student' : r; }
        function weeksAgo(date, ref) {
            const w = weeksBetween(date, ref);
            if (w === 0) return 'this week';
            return date > ref ? `in ${w} wk${w === 1 ? '' : 's'}` : `${w} wk${w === 1 ? '' : 's'} ago`;
        }

        // --- Special weeks (S-38 ¶21–23) ---
        // Iisang source of truth: meetingEditorData[week].weekType ('' | co | assembly | convention | memorial | none)
        const WEEK_TYPES = {
            '':         { label: 'Normal meeting' },
            co:         { label: 'Circuit overseer visit' },
            assembly:   { label: 'Circuit assembly week', noMeeting: true, tg: 'Linggo ng Pansirkitong Asamblea' },
            convention: { label: 'Regional convention week', noMeeting: true, tg: 'Linggo ng Panrehiyong Kombensiyon' },
            memorial:   { label: 'Memorial on a weekday', noMeeting: true, tg: 'Linggo ng Memoryal' },
            none:       { label: 'Other — no meeting', noMeeting: true, tg: '' }
        };
        let swPanelOpen = false;
        function getWeekType(thursday) {
            const t = (meetingEditorData[getMeetingEditorKey(thursday)] || {}).weekType || '';
            return WEEK_TYPES[t] ? t : '';
        }
        function isNoMeetingWeek(thursday) { return !!WEEK_TYPES[getWeekType(thursday)].noMeeting; }
        function weekTypeText(thursday) {
            const t = getWeekType(thursday);
            const md = meetingEditorData[getMeetingEditorKey(thursday)] || {};
            const note = t === 'co' ? (md.coName || '') : (md.noMeetingReason || '');
            return `${WEEK_TYPES[t].label}${note ? ' — ' + note : ''}`;
        }
        // Puwede bang magkaroon ng atas ang slot na ito sa linggong ito?
        function isSlotActive(date, type) {
            if (isNoMeetingWeek(date)) return false;
            if (getWeekType(date) === 'co' && (type === 'CBS' || type === 'CBS Reader')) return false;
            return true;
        }
        function confirmSpecialWeek(date, type) {
            if (isSlotActive(date, type)) return true;
            const t = getWeekType(date);
            const why = WEEK_TYPES[t].noMeeting
                ? `${weekRangeLabel(date)} is marked as "${WEEK_TYPES[t].label}" — there is no midweek meeting.`
                : `${weekRangeLabel(date)} is a circuit overseer visit — his service talk replaces the Congregation Bible Study (S-38 ¶21).`;
            return confirm(`${why}\n\nAssign anyway?`);
        }
        // ==================== v68: araw ng pulong sa gitnang sanlinggo ====================
        // Ang bawat linggo ay naka-key pa rin sa Huwebes nito (para hindi magalaw ang naka-save na data at backup).
        // Ang IPINAPAKITANG petsa lang ang inililipat sa araw ng pulong (hal. Martes = Huwebes − 2 araw).
        // Ang mga linggo bago ang "meetingDayFrom" ay nananatiling Huwebes (iyon ang araw noon).
        const MEETING_DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        function meetingDayIdx(thu) {
            const day = Number(meetingSettings.meetingDay) || 4;
            const from = meetingSettings.meetingDayFrom;
            if (from && /^\d{4}-\d{2}-\d{2}$/.test(from) && thu < thursdayOfWeek(from)) return 4;
            return day;
        }
        function meetingISO(thu) { return addDaysISO(thu, meetingDayIdx(thu) - 4); }
        function meetingDayName(thu) { return MEETING_DAY_NAMES[meetingDayIdx(thu)]; }
        // petsang ipapakita: kung week key (Huwebes) → araw ng pulong; ibang petsa → gaya pa rin
        function dispISO(d) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return d;
            return new Date(d + 'T12:00:00+08:00').getDay() === 4 ? meetingISO(d) : d;
        }
        function plainShortDate(d) { return new Date(d + 'T12:00:00+08:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }

        function thursdayOfWeek(dateStr) {
            const d = new Date(dateStr + 'T12:00:00+08:00');
            const offset = (d.getDay() + 6) % 7; // Monday = 0 … Sunday = 6
            const thu = new Date(d.getTime() + (3 - offset) * 86400000);
            return `${thu.getFullYear()}-${String(thu.getMonth() + 1).padStart(2, '0')}-${String(thu.getDate()).padStart(2, '0')}`;
        }
        function weekRangeLabel(thursday) {
            const t = new Date(thursday + 'T12:00:00+08:00');
            const mon = new Date(t.getTime() - 3 * 86400000), sun = new Date(t.getTime() + 3 * 86400000);
            const f = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
            return `Week of ${f(mon)} – ${f(sun)}, ${sun.getFullYear()}`;
        }
        function countStudentNames(thursday) {
            const md = meetingEditorData[getMeetingEditorKey(thursday)] || {};
            let n = (md.bibleReadingId || (md.bibleReadingName || '').trim()) ? 1 : 0;
            (md.ministryParts || []).forEach(p => {
                if (p.studentId || (p.name || '').trim()) n++;
                if (p.assistantId || (p.assistant || '').trim()) n++;
            });
            return n;
        }
        function clearStudentWeek(thursday) {
            const md = meetingEditorData[getMeetingEditorKey(thursday)];
            if (!md) return;
            md.bibleReadingId = ''; md.bibleReadingName = '';
            (md.ministryParts || []).forEach(p => { p.studentId = ''; p.name = ''; p.assistantId = ''; p.assistant = ''; });
        }
        function applyWeekType(thursday, type, note) {
            if (!WEEK_TYPES[type]) type = '';
            const md = getWeekData(thursday);
            md.weekType = type;
            if (note) { if (type === 'co') md.coName = note; else md.noMeetingReason = note; }
            saveMeetingEditorData();
            // Mga atas na hindi na matutuloy: buong linggo kapag walang pulong, o CBS kapag dalaw ng CO
            const gridGone = assignments.filter(a => a.date === thursday && !isSlotActive(thursday, a.type));
            const stuGone = WEEK_TYPES[type].noMeeting ? countStudentNames(thursday) : 0;
            if (gridGone.length + stuGone > 0) {
                const what = [gridGone.length ? `${gridGone.length} in the Assignments grid${type === 'co' ? ' (CBS conductor/reader)' : ''}` : '',
                              stuGone ? `${stuGone} student name(s)` : ''].filter(Boolean).join(' and ');
                if (confirm(`${weekRangeLabel(thursday)} already has ${what} that won't take place.\n\nRemove them so they don't count in anyone's history?`)) {
                    if (gridGone.length) {
                        pushAssignmentUndoState();
                        assignments = assignments.filter(a => !(a.date === thursday && !isSlotActive(thursday, a.type)));
                        saveData();
                    }
                    if (stuGone) { clearStudentWeek(thursday); saveMeetingEditorData(); }
                }
            }
            render();
        }
        function listSpecialWeeks() {
            return Object.keys(meetingEditorData)
                .map(k => (k.match(/^week_(\d{4}-\d{2}-\d{2})$/) || [])[1]).filter(Boolean)
                .filter(d => getWeekType(d)).sort();
        }
        function goToMonth(monthStr) {
            const el = document.getElementById('monthSelect');
            el.value = monthStr;
            updateGridStartMonth();
            render();
        }
        function renderSpecialWeeksPanel() {
            const el = document.getElementById('specialWeeksPanel');
            if (!el) return;
            const list = listSpecialWeeks();
            const today = manilaTodayISO();
            const upcoming = list.filter(d => d >= thursdayOfWeek(today)).length;
            const typeOpts = Object.keys(WEEK_TYPES).filter(v => v).map(v => `<option value="${v}">${WEEK_TYPES[v].label}</option>`).join('');
            const rows = list.map(d => {
                const t = getWeekType(d);
                const md = meetingEditorData[getMeetingEditorKey(d)] || {};
                const note = t === 'co' ? (md.coName || '') : (md.noMeetingReason || '');
                const monday = new Date(new Date(d + 'T12:00:00+08:00').getTime() - 3 * 86400000);
                const monthStr = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}`;
                return `<tr class="${d < thursdayOfWeek(today) ? 'sw-past' : ''}"><td>${escHtml(weekRangeLabel(d))}</td>
                    <td>${WEEK_TYPES[t].noMeeting ? '🚫' : '🧳'} ${escHtml(WEEK_TYPES[t].label)}</td>
                    <td>${note ? escHtml(note) : '<span class="stu-muted">—</span>'}</td>
                    <td class="sw-actions"><button class="btn-secondary text-sm" onclick="goToMonth('${monthStr}')">View</button>
                        <button class="stu-x" title="Set back to a normal meeting" onclick="removeSpecialWeek('${d}')">✕</button></td></tr>`;
            }).join('');
            el.innerHTML = `<details class="ms-panel" ${swPanelOpen ? 'open' : ''} ontoggle="swPanelOpen = this.open">
                <summary>📅 Special weeks — CO visit, assembly, convention, Memorial (${upcoming} upcoming)</summary>
                <div class="sw-body">
                    <div class="sw-add">
                        <label class="ms-field">Any date in that week<input type="date" id="swDate"></label>
                        <label class="ms-field">Type<select id="swType">${typeOpts}</select></label>
                        <label class="ms-field sw-note">Note (CO's name, venue…)<input type="text" id="swNote" placeholder="optional"></label>
                        <button class="btn-primary" onclick="addSpecialWeek()">+ Add</button>
                    </div>
                    <p class="sw-hint">Weeks run Monday to Sunday. An assembly or convention that weekend cancels the midweek meeting (S-38 ¶22), and so does a Memorial on Monday–Friday (S-38 ¶23). During a CO visit, his 30-minute service talk replaces the Congregation Bible Study (S-38 ¶21). Auto-assign skips these slots, and the S-140 is laid out to match.</p>
                    ${list.length ? `<table class="stu-table"><thead><tr><th>Week</th><th>Type</th><th>Note</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="stu-empty">No special weeks yet.</div>'}
                </div>
            </details>`;
        }
        function addSpecialWeek() {
            const date = document.getElementById('swDate')?.value || '';
            const type = document.getElementById('swType')?.value || '';
            const note = (document.getElementById('swNote')?.value || '').trim();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { alert('Choose a date first.'); return; }
            if (!type || !WEEK_TYPES[type]) return;
            const thu = thursdayOfWeek(date);
            const existing = getWeekType(thu);
            if (existing && existing !== type &&
                !confirm(`${weekRangeLabel(thu)} is already marked as "${WEEK_TYPES[existing].label}". Replace it with "${WEEK_TYPES[type].label}"?`)) return;
            swPanelOpen = true;
            applyWeekType(thu, type, note);
        }
        function removeSpecialWeek(thursday) {
            if (!getWeekType(thursday)) return;
            if (!confirm(`Set ${weekRangeLabel(thursday)} back to a normal meeting?`)) return;
            applyWeekType(thursday, '', null);
        }

        // --- Student clear / remove ---
        function clearStudentSlot(thursday, slot, which) {
            const md = getWeekData(thursday);
            if (slot === 'bible') {
                md.bibleReadingId = ''; md.bibleReadingName = '';
            } else {
                const part = (md.ministryParts || [])[slot];
                if (!part) return;
                if (which === 'assistant') { part.assistantId = ''; part.assistant = ''; }
                else { part.studentId = ''; part.name = ''; part.assistantId = ''; part.assistant = ''; }
            }
            saveMeetingEditorData();
            renderStudentsView();
        }
        function clearStudentPartsForMonth() {
            loadMeetingEditorData();
            const [year, month] = document.getElementById('monthSelect').value.split('-').map(Number);
            const label = new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
            const thursdays = getThursdaysForMonthByWeekStart(year, month);
            const n = thursdays.reduce((acc, t) => acc + countStudentNames(t), 0);
            if (!n) { alert(`There are no student names to clear for ${label}.`); return; }
            if (!confirm(`Clear all ${n} name(s) in the Bible Reading and Apply Yourself parts for ${label}?\n\nPart titles and the rest of the schedule stay.`)) return;
            thursdays.forEach(clearStudentWeek);
            saveMeetingEditorData();
            studentUndo = null;
            studentUndoSnapshots = [];
            renderStudentsView();
        }
function removePerson(id) {
            // v76: iisang pag-alis sa Roster, Assignments tab at Schedule Editor (tingnan ang moveAwayEverywhere)
            moveAwayEverywhere(id, null);
        }

        // --- Student auto-assign (empty slots only, preview first) ---
        let studentAutoPreview = null;
        // v7: kapag pantay ang score (hal. wala pang history), random ang mauuna sa auto-assign — hindi alphabetical.
        // Ang fairness (sino ang matagal nang walang bahagi) ay nananatiling pangunahing batayan.
        let studentShuffleKey = null;
        function studentTieBreak(a, b) {
            if (studentShuffleKey) return (studentShuffleKey[a.id] ?? 0.5) - (studentShuffleKey[b.id] ?? 0.5);
            return personLabel(a).localeCompare(personLabel(b)); // manual na dropdown: alphabetical para madaling hanapin
        }
        let studentUndo = null;
        // v13: buwan na pinipili (From–To), dalawang yugto: (1) lahat ng Estudyante muna, (2) saka ang mga Assistant.
        // opts.clears = [{thu, slot, role}] → "Fix": aalisin muna ang mga iyon (sa preview lang) at iyon lang ang pupunan.
        function startStudentAutoAssign(opts) {
            opts = opts || {};
            loadMeetingEditorData();
            if (people.length === 0) { alert('The roster is empty. Add people in the Roster first.'); return; }
            const range = getAutoRange('students');
            const fixMode = Array.isArray(opts.clears) && opts.clears.length > 0;
            const thursdays = fixMode ? [...new Set(opts.clears.map(c => c.thu))].sort()
                : range.months.flatMap(([y, m]) => getThursdaysForMonthByWeekStart(y, m));
            const original = JSON.stringify(meetingEditorData);
            studentShuffleKey = Object.fromEntries(people.map(p => [p.id, Math.random()])); // bagong shuffle bawat takbo
            const proposals = [];
            let unfilled = 0, skippedUnknown = 0, skippedWeeks = 0, noParts = 0, skippedPast = 0;
            const stuFrom = thursdayOfWeek(manilaTodayISO());
            const only = fixMode ? new Set() : null;
            const replaced = {};
            if (fixMode) {
                opts.clears.forEach(c => {
                    const md = getWeekData(c.thu);
                    if (c.slot === 'bible') {
                        replaced[`${c.thu}|bible|student`] = md.bibleReadingName || '';
                        md.bibleReadingId = ''; md.bibleReadingName = '';
                        only.add(`${c.thu}|bible|student`);
                        return;
                    }
                    const part = (md.ministryParts || [])[c.slot];
                    if (!part) return;
                    if (c.role === 'assistant') {
                        replaced[`${c.thu}|${c.slot}|assistant`] = part.assistant || '';
                        part.assistantId = ''; part.assistant = '';
                        only.add(`${c.thu}|${c.slot}|assistant`);
                    } else {
                        replaced[`${c.thu}|${c.slot}|student`] = part.name || '';
                        replaced[`${c.thu}|${c.slot}|assistant`] = part.assistant || '';
                        part.studentId = ''; part.name = ''; part.assistantId = ''; part.assistant = '';
                        only.add(`${c.thu}|${c.slot}|student`); only.add(`${c.thu}|${c.slot}|assistant`);
                    }
                });
            }
            const allowed = key => !only || only.has(key);
            const weeks = [];
            thursdays.forEach(thu => {
                if (isNoMeetingWeek(thu)) { skippedWeeks++; return; }
                if (thu < stuFrom) { skippedPast++; return; }
                if (!(getWeekData(thu).ministryParts || []).length) noParts++;
                weeks.push(thu);
            });
            const push = (thu, slot, role, pick, title, tag) => {
                const k = `${thu}|${slot}|${role}`;
                proposals.push({ thu, slot, role, personId: pick.p.id, title, info: pick.info + (tag ? ' · ' + tag : ''), replaced: replaced[k] || '' });
            };
            // v58: kahit N pares ng brother bawat buwan sa Maging Mahusay sa Ministeryo (demonstrasyong may assistant),
            //      ikinakalat sa iba't ibang linggo. Ang assistant ay brother din (parehong kasarian); RP + RP ay iniiwasan pa rin.
            const brotherSlots = new Set();
            const brotherSid = p => { const id = p.studentId || findPersonByName(p.name)?.id; return !!id && getPerson(id)?.gender === 'Brother'; };
            if (fixMode) {
                Object.entries(replaced).forEach(([k, name]) => {
                    const [thu, slot, role] = k.split('|');
                    if (role !== 'student' || slot === 'bible') return;
                    const part = ((meetingEditorData[getMeetingEditorKey(thu)] || {}).ministryParts || [])[+slot];
                    if (part && isPairKind(getPartKind(part)) && findPersonByName(name)?.gender === 'Brother') brotherSlots.add(`${thu}|${slot}`);
                });
            } else if (brotherPairTarget() > 0) {
                range.months.forEach(([y, m]) => {
                    const monthThus = getThursdaysForMonthByWeekStart(y, m).filter(t => !isNoMeetingWeek(t));
                    const hasBro = new Set();
                    let have = 0;
                    monthThus.forEach(t => ((meetingEditorData[getMeetingEditorKey(t)] || {}).ministryParts || []).forEach(p => {
                        if (isPairKind(getPartKind(p)) && brotherSid(p)) { have++; hasBro.add(t); }
                    }));
                    const open = monthThus.filter(t => weeks.includes(t) && !hasBro.has(t)).map(t => ({
                        t, slots: ((meetingEditorData[getMeetingEditorKey(t)] || {}).ministryParts || []).map((p, i) => ({ p, i }))
                            .filter(x => isPairKind(getPartKind(x.p)) && !x.p.studentId && !(x.p.name || '').trim())
                    })).filter(w => w.slots.length);
                    const n = Math.min(brotherPairTarget() - have, open.length);
                    for (let k = 0; k < n; k++) {
                        const w = open[Math.floor((k + 0.5) * open.length / n)];
                        const x = w.slots[Math.floor(Math.random() * w.slots.length)];
                        brotherSlots.add(`${w.t}|${x.i}`);
                    }
                });
            }
            // Yugto 1: Estudyante (Bible reading + student parts)
            weeks.forEach(thu => {
                const md = getWeekData(thu);
                if (allowed(`${thu}|bible|student`) && !(md.bibleReadingId || (md.bibleReadingName || '').trim())) {
                    const pick = rankStudentCandidates(thu, 'bible', '').find(c => !c.conflict);
                    if (pick) { md.bibleReadingId = pick.p.id; md.bibleReadingName = personName(pick.p); push(thu, 'bible', 'student', pick, '3. Pagbabasa ng Bibliya (4 min.)'); }
                    else unfilled++;
                }
                (md.ministryParts || []).forEach((part, i) => {
                    const kind = getPartKind(part);
                    if (isLeaderKind(kind)) return;
                    if (kind === 'unknown') { if (!(part.name || '').trim()) skippedUnknown++; return; }
                    if (!allowed(`${thu}|${i}|student`) || part.studentId || (part.name || '').trim()) return;
                    const ranked = rankStudentCandidates(thu, kind, '');
                    const broSlot = brotherSlots.has(`${thu}|${i}`);
                    let pick = broSlot ? ranked.find(c => !c.conflict && c.p.gender === 'Brother') : null;
                    if (!pick) pick = ranked.find(c => !c.conflict);
                    if (!pick) { unfilled++; return; }
                    part.studentId = pick.p.id; part.name = personName(pick.p);
                    push(thu, i, 'student', pick, part.title, broSlot && pick.p.gender === 'Brother' ? '👥 brother pair' : '');
                });
            });
            // Yugto 2: Assistant
            weeks.forEach(thu => {
                const md = getWeekData(thu);
                (md.ministryParts || []).forEach((part, i) => {
                    const kind = getPartKind(part);
                    if (isLeaderKind(kind) || kind === 'unknown' || !STUDENT_KINDS[kind]?.assistant) return;
                    if (!allowed(`${thu}|${i}|assistant`) || part.assistantId || (part.assistant || '').trim()) return;
                    const student = getPerson(part.studentId) || findPersonByName(part.name);
                    if (!student) return;
                    const pickA = rankAssistantCandidates(thu, student, '').find(c => !c.conflict);
                    if (!pickA) { unfilled++; return; }
                    part.assistantId = pickA.p.id; part.assistant = personName(pickA.p);
                    push(thu, i, 'assistant', pickA, part.title, brotherSlots.has(`${thu}|${i}`) && student.gender === 'Brother' ? '👥 brother pair' : '');
                });
            });
            studentShuffleKey = null;
            meetingEditorData = JSON.parse(original); // walang na-save; preview lang
            const ord = s => s === 'bible' ? -1 : s;
            proposals.sort((a, b) => a.thu.localeCompare(b.thu) || ord(a.slot) - ord(b.slot) || (a.role === 'student' ? 0 : 1) - (b.role === 'student' ? 0 : 1));
            const brotherPairsPlanned = proposals.filter(p => p.role === 'student' && /brother pair/.test(p.info)).length;
            studentAutoPreview = { proposals, unfilled, skippedUnknown, skippedWeeks, noParts, skippedPast, brotherPairsPlanned,
                rangeLabel: fixMode ? '' : range.label, clears: fixMode ? opts.clears.slice() : null, fixInfo: opts.fixInfo || '' };
            renderStudentAutoPreview();
            document.getElementById('studentAutoModal').classList.remove('hidden');
            document.body.classList.add('modal-open');
        }
        function renderStudentAutoPreview() {
            const pv = studentAutoPreview;
            if (!pv) return;
            const c = document.getElementById('studentAutoContent');
            const s = document.getElementById('studentAutoSummary');
            const extras = [];
            if (pv.unfilled) extras.push(`${pv.unfilled} slot(s) with no eligible person`);
            if (pv.skippedUnknown) extras.push(`${pv.skippedUnknown} part(s) skipped — set the part type first`);
            if (pv.skippedWeeks) extras.push(`${pv.skippedWeeks} no-meeting week(s) skipped`);
            if (pv.noParts) extras.push(`${pv.noParts} week(s) without workbook parts`);
            if (pv.skippedPast) extras.push(`${pv.skippedPast} past week(s) skipped`);
            if (pv.brotherPairsPlanned) extras.push(`${pv.brotherPairsPlanned} brother pair(s) in Apply Yourself`);
            const head = pv.clears ? `🔁 Fix: ${pv.fixInfo || 'repeated partners and back-to-back parts'} — ` : (pv.rangeLabel ? `${pv.rangeLabel}: ` : '');
            if (s) s.textContent = `${head}${pv.proposals.length} proposed name(s)` + (extras.length ? ' • ' + extras.join(' • ') : '') +
                (pv.clears ? '. Only the listed parts change.' : '. Discussion parts are left for you. Among people with equal priority the order is random — press 🔀 Shuffle Again for a different draw.');
            if (!c) return;
            if (!pv.proposals.length) {
                c.innerHTML = `<div class="stu-empty">${pv.clears ? 'No better choice was found for these parts — they would stay empty. Cancel to keep them as they are.' : 'Nothing to fill — every student slot in this range already has a name.'}</div>`;
                return;
            }
            let h = '', last = '';
            pv.proposals.forEach((pr, idx) => {
                if (pr.thu !== last) {
                    h += `<div class="sap-week">${new Date(dispISO(pr.thu) + 'T12:00:00+08:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</div>`;
                    last = pr.thu;
                }
                const p = getPerson(pr.personId);
                h += `<div class="sap-row"><span class="sap-title">${escHtml(pr.title)}</span>
                    <span class="sap-role ${pr.role === 'assistant' ? 'sap-asst' : ''}">${pr.role === 'assistant' ? 'Assistant' : 'Student'}</span>
                    <span class="sap-name">${escHtml(personLabel(p))}${p && p.pioneer ? ' <span class="stu-badge">RP</span>' : ''}${pr.replaced ? `<span class="sap-was">was: ${escHtml(pr.replaced)}</span>` : ''}</span><span class="sap-info">${escHtml(pr.info)}</span>
                    <button class="stu-x" title="Remove from this preview" onclick="removeStudentAutoItem(${idx})">✕</button></div>`;
            });
            c.innerHTML = h;
        }
        function removeStudentAutoItem(idx) {
            const pv = studentAutoPreview;
            const pr = pv?.proposals[idx];
            if (!pr) return;
            // kapag inalis ang estudyante, aalisin din ang assistant na pinili para sa kaniya
            pv.proposals = pv.proposals.filter((x, i) => i !== idx &&
                !(pr.role === 'student' && x.role === 'assistant' && x.thu === pr.thu && x.slot === pr.slot));
            renderStudentAutoPreview();
        }
        function closeStudentAutoModal() {
            studentAutoPreview = null;
            document.getElementById('studentAutoModal').classList.add('hidden');
            document.body.classList.remove('modal-open');
        }
        function applyStudentAutoAssign() {
            const pv = studentAutoPreview;
            if (!pv || (!pv.proposals.length && !pv.clears)) { closeStudentAutoModal(); return; }
            loadMeetingEditorData();
            const snapshots = [];
            if (pv.clears) {
                // Fix mode: alisin muna ang mga papalitan (may snapshot para sa ↩ Undo)
                pv.clears.forEach(c => {
                    const md = getWeekData(c.thu);
                    if (c.slot === 'bible') {
                        snapshots.push({ thu: c.thu, slot: 'bible', bibleReadingId: md.bibleReadingId || '', bibleReadingName: md.bibleReadingName || '' });
                        md.bibleReadingId = ''; md.bibleReadingName = '';
                        return;
                    }
                    const part = (md.ministryParts || [])[c.slot];
                    if (!part) return;
                    snapshots.push({ thu: c.thu, slot: c.slot, studentId: part.studentId || '', name: part.name || '', assistantId: part.assistantId || '', assistant: part.assistant || '' });
                    if (c.role !== 'assistant') { part.studentId = ''; part.name = ''; }
                    part.assistantId = ''; part.assistant = '';
                });
            }
            const applied = [];
            pv.proposals.forEach(pr => {
                const p = getPerson(pr.personId);
                if (!p) return;
                const md = getWeekData(pr.thu);
                if (pr.slot === 'bible') {
                    if (md.bibleReadingId || (md.bibleReadingName || '').trim()) return;
                    md.bibleReadingId = p.id; md.bibleReadingName = personName(p);
                    applied.push(pr); return;
                }
                const part = (md.ministryParts || [])[pr.slot];
                if (!part) return;
                if (pr.role === 'student') {
                    if (part.studentId || (part.name || '').trim()) return;
                    part.studentId = p.id; part.name = personName(p);
                } else {
                    const stu = getPerson(part.studentId) || findPersonByName(part.name);
                    if (!stu || stu.gender !== p.gender || part.assistantId || (part.assistant || '').trim()) return;
                    part.assistantId = p.id; part.assistant = personName(p);
                }
                applied.push(pr);
            });
            // Fix mode: kung walang nahanap na kapalit (o inalis mo sa preview), ibalik ang dati para hindi maiwang bakante
            snapshots.forEach(sn => {
                const md = getWeekData(sn.thu);
                if (sn.slot === 'bible') {
                    if (!md.bibleReadingId && !(md.bibleReadingName || '').trim() && sn.bibleReadingName) { md.bibleReadingId = sn.bibleReadingId; md.bibleReadingName = sn.bibleReadingName; }
                    return;
                }
                const part = (md.ministryParts || [])[sn.slot];
                if (!part) return;
                const noStu = !part.studentId && !(part.name || '').trim(), noAsst = !part.assistantId && !(part.assistant || '').trim();
                if (noStu && sn.name) {
                    part.studentId = sn.studentId; part.name = sn.name;
                    if (noAsst) { part.assistantId = sn.assistantId; part.assistant = sn.assistant; }
                } else if (noAsst && sn.assistant && (part.studentId === sn.studentId || part.name === sn.name)) {
                    part.assistantId = sn.assistantId; part.assistant = sn.assistant;
                }
            });
            saveMeetingEditorData();
            studentUndo = applied.length ? applied : null;
            studentUndoSnapshots = snapshots;
            if (!studentUndo && snapshots.length) studentUndo = [];
            const fix = !!pv.clears;
            closeStudentAutoModal();
            render();
            alert(`${fix ? 'Fixed' : 'Applied'} ${applied.length} student assignment(s). You can undo with ↩ Undo Auto-Assign.` +
                (fix ? '\n\nIf you already printed S-89 slips for these weeks, print the changed ones again.' : ''));
        }
        function undoStudentAutoAssign() {
            if (!studentUndo) return;
            if (!confirm(`Undo the last auto-assign${studentUndoSnapshots.length ? ' / fix' : ''}?\n\nNames you changed afterwards are kept.`)) return;
            loadMeetingEditorData();
            let n = 0;
            studentUndo.forEach(pr => {
                const md = meetingEditorData[getMeetingEditorKey(pr.thu)];
                if (!md) return;
                if (pr.slot === 'bible') {
                    if (md.bibleReadingId === pr.personId) { md.bibleReadingId = ''; md.bibleReadingName = ''; n++; }
                    return;
                }
                const part = (md.ministryParts || [])[pr.slot];
                if (!part) return;
                if (pr.role === 'student' && part.studentId === pr.personId) { part.studentId = ''; part.name = ''; n++; }
                if (pr.role === 'assistant' && part.assistantId === pr.personId) { part.assistantId = ''; part.assistant = ''; n++; }
            });
            let restored = 0;
            studentUndoSnapshots.forEach(sn => {
                const md = meetingEditorData[getMeetingEditorKey(sn.thu)];
                if (!md) return;
                if (sn.slot === 'bible') {
                    if (!md.bibleReadingId && !(md.bibleReadingName || '').trim() && sn.bibleReadingName) { md.bibleReadingId = sn.bibleReadingId; md.bibleReadingName = sn.bibleReadingName; restored++; }
                    return;
                }
                const part = (md.ministryParts || [])[sn.slot];
                if (!part) return;
                if (!part.studentId && !(part.name || '').trim() && sn.name) { part.studentId = sn.studentId; part.name = sn.name; restored++; }
                if (!part.assistantId && !(part.assistant || '').trim() && sn.assistant) { part.assistantId = sn.assistantId; part.assistant = sn.assistant; restored++; }
            });
            studentUndo = null;
            studentUndoSnapshots = [];
            saveMeetingEditorData();
            renderStudentsView();
            alert(`Removed ${n} name(s)` + (restored ? `, restored ${restored} earlier name(s).` : '.'));
        }


        // Petsa ngayon sa Manila bilang YYYY-MM-DD (hindi umaasa sa locale format ng browser)
        function manilaTodayISO() {
            const p = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila' }));
            return `${p.getFullYear()}-${String(p.getMonth() + 1).padStart(2, '0')}-${String(p.getDate()).padStart(2, '0')}`;
        }

        // ==================== S-38 elder-only: ayusin ang mga dating atas (v5) ====================
        // Ang mga patakaran ay pumipigil lang sa BAGONG atas. Ang mga atas na nagawa bago ang update
        // (hal. auto-assign noong Hakbang 2) ay nananatili hangga't hindi inaayos — dito sila hinahanap.

        // Itugma ang category sa grid sa Atas sa Masterlist (Elder / MS / Brother).
        // Mahalaga: ang brother na walang category ay itinuturing na "Elder" ng lumang code.
        function refreshBrotherCategories() {
            let n = 0;
            people.forEach(p => {
                const cat = p.atas === 'Elder' ? 'Elder' : p.atas === 'MS' ? 'MS' : (p.gender === 'Brother' && p.atas !== 'Bible Student' ? 'Brother' : null);
                if (!cat) return;
                const b = brothers.find(x => normalizeBrotherName(x.name) === normalizeBrotherName(personName(p)));
                if (b && b.category !== cat) { b.category = cat; n++; }
            });
            return n;
        }

        function findS38Conflicts() {
            const today = manilaTodayISO();
            const fromThu = thursdayOfWeek(today);
            const out = [];
            const dates = [...new Set(assignments.map(a => a.date))].filter(d => d >= fromThu).sort();
            dates.forEach(date => {
                if (isNoMeetingWeek(date)) return;
                ELDER_ONLY_TYPES.forEach(type => {
                    if (!requiresElder(date, type)) return;
                    if (type === 'CBS' && getWeekType(date) === 'co') return;
                    assignments.filter(a => a.date === date && a.type === type).forEach(a => {
                        const b = brothers.find(x => x.id === a.brotherId);
                        if (b && getBrotherCategory(b) !== 'Elder') out.push({ id: a.id, date, type, label: typeLabel(type), brother: b });
                    });
                });
                assignments.filter(a => a.date === date && a.type === 'Pamumuhay').forEach(a => {
                    const i = pamIndexOf(a); // v62
                    if (!isElderLivingSlot(date, i)) return;
                    const b = brothers.find(x => x.id === a.brotherId);
                    if (b && getBrotherCategory(b) !== 'Elder') out.push({ id: a.id, date, type: 'Pamumuhay', label: isLocalNeedsSlot(date, i) ? 'Local Needs' : 'Living as Christians (elder part)', brother: b });
                });
                // v10: ang may tag na "Brother" ay CBS Reader lang
                assignments.filter(a => a.date === date && isSlotActive(date, a.type)).forEach(a => {
                    if (out.some(o => o.id === a.id)) return;
                    const b = brothers.find(x => x.id === a.brotherId);
                    if (b && !categoryAllowsType(b, a.type)) out.push({ id: a.id, date, type: a.type, label: typeLabel(a.type), brother: b, rule: 'brother' });
                    else if (b && a.type === 'CBS Reader' && getBrotherCategory(b) === 'Elder') out.push({ id: a.id, date, type: a.type, label: typeLabel(a.type), brother: b, rule: 'reader' });
                });
            });
            // v12: MS sa 10-min talk — ang mga lampas sa N bawat buwan (binibilang pati ang mga naunang linggo ng buwan)
            const cap = msTalkCap(), byMonth = {};
            assignments.filter(a => a.type === '10 mins talk' && !isNoMeetingWeek(a.date)).sort((x, y) => x.date.localeCompare(y.date)).forEach(a => {
                const b = brothers.find(x => x.id === a.brotherId);
                if (b && getBrotherCategory(b) === 'MS') (byMonth[meetingMonthKey(a.date)] = byMonth[meetingMonthKey(a.date)] || []).push({ a, b });
            });
            Object.values(byMonth).forEach(list => list.forEach(({ a, b }, i) => {
                if (i >= cap && a.date >= fromThu && !out.some(o => o.id === a.id))
                    out.push({ id: a.id, date: a.date, type: a.type, label: typeLabel(a.type), brother: b, rule: 'mstalk' });
            }));
            // v61: dalawang MS sa Living as Christians sa iisang linggo — ang ikalawa ay dapat elder
            const lcByDate = {};
            assignments.filter(a => a.type === 'Pamumuhay' && /^\d{4}-\d{2}-\d{2}$/.test(a.date || '') && a.date >= fromThu && !isNoMeetingWeek(a.date))
                .forEach(a => { (lcByDate[a.date] = lcByDate[a.date] || []).push(a); });
            Object.values(lcByDate).forEach(list => {
                const ms = list.filter(a => isMSBrotherId(a.brotherId));
                ms.slice(1).forEach(a => { if (!out.some(o => o.id === a.id)) out.push({ id: a.id, date: a.date, type: a.type, label: 'Living as Christians', brother: brothers.find(x => x.id === a.brotherId), rule: 'mslivweek' }); });
            });
            // v59: MS sa 15-min na Living as Christians — ang lampas sa N bawat buwan (hindi kasama ang mas maiikling bahagi)
            const lcap = msLivingTarget(), byMonthL = {};
            assignments.filter(a => a.type === 'Pamumuhay' && /^\d{4}-\d{2}-\d{2}$/.test(a.date || '') && !isNoMeetingWeek(a.date))
                .sort((x, y) => x.date.localeCompare(y.date)).forEach(a => {
                    const b = brothers.find(x => x.id === a.brotherId);
                    if (!b || getBrotherCategory(b) !== 'MS' || isShortLivingSlot(a.date, pamIndexOf(a))) return;
                    (byMonthL[meetingMonthKey(a.date)] = byMonthL[meetingMonthKey(a.date)] || []).push({ a, b });
                });
            Object.values(byMonthL).forEach(list => list.forEach(({ a, b }, i) => {
                if (i >= lcap && a.date >= fromThu && !out.some(o => o.id === a.id))
                    out.push({ id: a.id, date: a.date, type: a.type, label: 'Living as Christians', brother: b, rule: 'msliving' });
            }));
            return out.sort((x, y) => x.date.localeCompare(y.date));
        }

        // ==================== v58: buwanang pagsasanay ng MS (10-min talk at Living as Christians) ====================
        // Mga atas sa mga susunod na linggo ng buwan na hawak ng hindi-MS at puwedeng ibigay sa MS
        function msSwapSlots(monthKey, type) {
            const thisThu = thursdayOfWeek(manilaTodayISO());
            const [y, m] = monthKey.split('-').map(Number);
            const out = [];
            getThursdaysForMonthByWeekStart(y, m).filter(d => d > thisThu && !isNoMeetingWeek(d)).forEach(d => {
                assignments.filter(a => a.date === d && a.type === type).forEach(a => {
                    const i = type === 'Pamumuhay' ? pamIndexOf(a) : 0; // v62
                    if (isMSBrotherId(a.brotherId)) return;
                    if (type === 'Pamumuhay' && (isElderLivingSlot(d, i) || isShortLivingSlot(d, i) || msLivingOnDate(d) > 0)) return;
                    if (type === '10 mins talk' && msTalkAdjacent(d)) return;
                    out.push(a);
                });
            });
            return out;
        }
        function findMsTargetGaps() {
            const thisThu = thursdayOfWeek(manilaTodayISO());
            const months = [...new Set(assignments.filter(a => /^\d{4}-\d{2}-\d{2}$/.test(a.date || '') && a.date > thisThu).map(a => meetingMonthKey(a.date)))].sort();
            const out = [];
            months.forEach(mk => {
                [['10 mins talk', msTalkCap()], ['Pamumuhay', msLivingTarget()]].forEach(([type, want]) => {
                    if (!want) return;
                    const have = msCountInMonth(mk, type);
                    if (have >= want || !msSwapSlots(mk, type).length) return;
                    out.push({ month: mk, type, have, want });
                });
            });
            return out;
        }
        function msTargetFp(g) { return `mt|${g.month}|${g.type}|${g.have}`; }
        function msMonthLabel(mk) { return new Date(mk + '-15T12:00:00+08:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' }); }
        function renderMsTargetBanner() {
            const all = findMsTargetGaps();
            const accepted = pruneAcceptedWarnings(all.map(msTargetFp), ['mt|']);
            const list = all.filter(g => !accepted.has(msTargetFp(g)));
            if (!list.length) return '';
            const items = list.map(g => `${msMonthLabel(g.month)}: ${g.have} of ${g.want} MS ${g.type === '10 mins talk' ? '10-min talk' : 'on a 15-min Living as Christians part'}`).join(' · ');
            return `<div class="s38-banner banner-closable"><button class="banner-x" title="Accept these — they will not show again unless the numbers change" onclick="dismissMsTargetBanner()">✕</button>🎓 <b>Training ministerial servants</b> — each month: ${msTalkCap()} MS 10-min talk${msTalkCap() === 1 ? '' : 's'} (not back-to-back) and ${msLivingTarget()} MS on a 15-min Living as Christians part (shorter parts don't count).
                <div class="s38-list">${items}</div>
                <button class="btn-primary text-sm" onclick="fixMsTargets()">🎓 Give these to MS</button></div>`;
        }
        function dismissMsTargetBanner() {
            const acc = getAcceptedWarnings();
            acceptWarnings(findMsTargetGaps().filter(g => !acc.has(msTargetFp(g))).map(msTargetFp));
            renderGrid();
        }
        // Papalitan ang ilang atas ng hindi-MS ng pinakamungkahing MS (parehong fairness engine), hanggang maabot ang target
        function fixMsTargets() {
            const acc = getAcceptedWarnings();
            const gaps = findMsTargetGaps().filter(g => !acc.has(msTargetFp(g)));
            if (!gaps.length) { alert('Every upcoming month already has its MS 10-min talks and MS part in Living as Christians.'); return; }
            const original = JSON.parse(JSON.stringify(assignments));
            const plan = [], stuck = [];
            gaps.forEach(g => {
                let have = msCountInMonth(g.month, g.type);
                // MS na walang bahagi sa katabing pulong lang — para hindi makagawa ng bagong magkasunod na bahagi
                for (const maxTier of [0]) {
                    for (const a0 of msSwapSlots(g.month, g.type)) {
                        if (have >= g.want) break;
                        const a = assignments.find(x => x.id === a0.id);
                        if (!a || isMSBrotherId(a.brotherId)) continue;
                        if (g.type === '10 mins talk' && msTalkAdjacent(a.date)) continue; // nagbago dahil sa naunang palit
                        const fromId = a.brotherId;
                        a.brotherId = '__vacant__';
                        const taken = new Set(assignments.filter(x => x.date === a.date && x.id !== a.id).map(x => x.brotherId));
                        const pick = (getSuggestionsForSlot(a.date, a.type) || [])
                            .find(x => getBrotherCategory(x.brother) === 'MS' && !taken.has(x.brother.id) && x.tier <= maxTier);
                        if (pick) { a.brotherId = pick.brother.id; have++; plan.push({ id: a.id, date: a.date, type: a.type, from: brothers.find(b => b.id === fromId), to: pick.brother }); }
                        else a.brotherId = fromId;
                    }
                }
                if (have < g.want) stuck.push({ ...g, have });
            });
            assignments = original; // preview lang
            if (!plan.length) { alert('No ministerial servant is free for these weeks without a back-to-back part. Try another month, or assign one by hand.'); return; }
            const lines = plan.map(p => `• ${shortDate(p.date)} ${typeLabel(p.type)}: ${p.from ? p.from.name : '—'} → ${p.to.name} (MS)`);
            const left = stuck.map(g => `${msMonthLabel(g.month)} ${g.type === '10 mins talk' ? '10-min talk' : 'Living as Christians'} (${g.have} of ${g.want})`);
            if (!confirm(`Give ${plan.length} part(s) to ministerial servants?\n\n${lines.join('\n')}` +
                (left.length ? `\n\nStill short (no free MS without a back-to-back part): ${left.join(', ')}` : '') +
                `\n\nIf you already shared the S-140 for these months, export it again after this.\nYou can undo with ↩ Undo Last.`)) return;
            pushAssignmentUndoState();
            plan.forEach(p => { const a = assignments.find(x => x.id === p.id); if (a) a.brotherId = p.to.id; });
            saveData();
            render();
        }

        function renderS38ConflictBanner() {
            const list = findS38Conflicts();
            if (!list.length) return '';
            const names = list.slice(0, 4).map(c => `${shortDate(c.date)} ${c.label}: ${escHtml(c.brother.name)} (${getBrotherCategory(c.brother)})`).join(' · ');
            const n = r => list.filter(c => (c.rule || 'elder') === r).length;
            const eldN = n('elder'), broN = n('brother'), rdN = n('reader'), mtN = n('mstalk'), lvN = n('msliving'), lwN = n('mslivweek');
            const rules = [eldN ? 'Chairman, CBS conductor and Local Needs are elder-only (S-38)' : '', broN ? 'brothers tagged "Brother" may only be CBS Reader' : '',
                rdN ? 'CBS Reader goes to ministerial servants and brothers' : '', mtN ? `ministerial servants give the 10-min talk at most ${msTalkCap()}× a month` : '',
                lvN ? `ministerial servants take a 15-min Living as Christians part ${msLivingTarget()}× a month (shorter parts are fine)` : '',
                lwN ? 'when Living as Christians has two parts, one goes to an elder and one to an MS' : ''].filter(Boolean).join('; ');
            return `<div class="s38-banner">⚠ <b>${list.length} upcoming assignment${list.length === 1 ? '' : 's'}</b> ${list.length === 1 ? 'breaks' : 'break'} the assignment rules — ${rules}. They were made before the rule was added.
                <div class="s38-list">${names}${list.length > 4 ? ` · …and ${list.length - 4} more` : ''}</div>
                <button class="btn-primary text-sm" onclick="fixS38Conflicts()">🛠 ${eldN === list.length ? 'Replace with elders' : 'Fix these assignments'}</button></div>`;
        }

        // Papalitan ang bawat maling atas ng pinakamungkahing elder (parehong fairness engine),
        // nang hindi ginagalaw ang posisyon nito (mahalaga sa Local Needs na nakabatay sa pagkakasunod).
        function fixS38Conflicts() {
            const list = findS38Conflicts();
            if (!list.length) { alert('No conflicts — every upcoming Chairman, CBS conductor and Local Needs part is held by an elder, brothers tagged "Brother" and no elders are on CBS Reader, and ministerial servants are within the 10-min talk and Living as Christians limits.'); return; }
            const original = JSON.parse(JSON.stringify(assignments));
            const plan = [];
            list.forEach(c => {
                const a = assignments.find(x => x.id === c.id);
                if (!a) return;
                const taken = new Set(assignments.filter(x => x.date === c.date && x.id !== c.id).map(x => x.brotherId));
                const keepId = a.brotherId;
                a.brotherId = '__vacant__'; // v59: para tama ang slot ng Living as Christians habang pumipili
                const pick = (getSuggestionsForSlot(c.date, c.type) || [])
                    .find(s => (c.rule || getBrotherCategory(s.brother) === 'Elder') && !taken.has(s.brother.id) && s.brother.id !== c.brother.id);
                plan.push({ ...c, to: pick ? pick.brother : null });
                if (pick) a.brotherId = pick.brother.id; // pansamantala, para mabilang sa susunod na pili
                else { a.brotherId = keepId; assignments = assignments.filter(x => x.id !== c.id); }
            });
            assignments = original; // preview lang hanggang pumayag
            const lines = plan.map(p => `• ${shortDate(p.date)} ${p.label}: ${p.brother.name} (${getBrotherCategory(p.brother)}) → ${p.to ? p.to.name : '(left empty — no eligible brother)'}`);
            const shown = lines.slice(0, 15).join('\n') + (lines.length > 15 ? `\n…and ${lines.length - 15} more` : '');
            const onlyElder = plan.every(p => !p.rule);
            if (!confirm(`${onlyElder ? `Replace ${plan.length} assignment(s) with elders?` : `Fix ${plan.length} assignment(s)?`}\n\n${shown}\n\nYou can undo with ↩ Undo Last.`)) return;
            pushAssignmentUndoState();
            plan.forEach(p => {
                const a = assignments.find(x => x.id === p.id);
                if (!a) return;
                if (p.to) a.brotherId = p.to.id;
                else assignments = assignments.filter(x => x.id !== p.id);
            });
            saveData();
            render();
            const empty = plan.filter(p => !p.to).length;
            alert(`Replaced ${plan.length - empty} assignment(s).` + (empty ? `\n${empty} slot(s) left empty — assign them manually.` : ''));
        }

        // ==================== v39: mga atas sa linggong WALANG PULONG (detect + linisin kahit kailan) ====================
        // Kahit nailagay na ang atas bago namarkahan ang linggo bilang special (assembly/convention/Memorial)
        // o CO visit, hahanapin at aalisin dito ANUMANG ORAS — hindi lang sa sandaling i-toggle ang week type.
        function findNoMeetingConflicts() {
            const fromThu = thursdayOfWeek(manilaTodayISO());
            const gridItems = [];
            assignments.filter(a => a.date >= fromThu && !isSlotActive(a.date, a.type)).forEach(a => {
                const b = brothers.find(x => x.id === a.brotherId);
                gridItems.push({ id: a.id, date: a.date, type: a.type, label: typeLabel(a.type), brother: b || null });
            });
            const studentWeeks = [];
            listSpecialWeeks().filter(d => d >= fromThu && isNoMeetingWeek(d)).forEach(d => {
                const n = countStudentNames(d);
                if (n > 0) studentWeeks.push({ date: d, count: n });
            });
            gridItems.sort((x, y) => x.date.localeCompare(y.date));
            studentWeeks.sort((x, y) => x.date.localeCompare(y.date));
            const weeks = new Set([...gridItems.map(g => g.date), ...studentWeeks.map(w => w.date)]);
            return { gridItems, studentWeeks, weeks, total: gridItems.length + studentWeeks.reduce((s, w) => s + w.count, 0) };
        }

        function renderNoMeetingBanner() {
            const { gridItems, studentWeeks, weeks, total } = findNoMeetingConflicts();
            if (!total) return '';
            const detail = gridItems.slice(0, 4).map(g => `${shortDate(g.date)} ${g.label}${g.brother ? ': ' + escHtml(g.brother.name) : ''}`)
                .concat(studentWeeks.map(w => `${shortDate(w.date)}: ${w.count} student name(s)`));
            const shown = detail.slice(0, 4).join(' · ');
            return `<div class="s38-banner">⚠ <b>${total} part${total === 1 ? '' : 's'}</b> ${total === 1 ? 'is' : 'are'} still assigned on ${weeks.size} week${weeks.size === 1 ? '' : 's'} with no meeting (assembly, convention, Memorial) or on the CBS slot during a CO visit. They were assigned before the week was marked special.
                <div class="s38-list">${shown}${detail.length > 4 ? ' · …and more' : ''}</div>
                <button class="btn-primary text-sm" onclick="clearNoMeetingConflicts()">🧹 Clear these</button></div>`;
        }

        function clearNoMeetingConflicts() {
            const { gridItems, studentWeeks, weeks, total } = findNoMeetingConflicts();
            if (!total) { alert('Nothing to clear — no parts are assigned on a no-meeting week or on a CO-visit CBS slot.'); return; }
            const lines = gridItems.map(g => `• ${shortDate(g.date)} ${g.label}${g.brother ? ': ' + g.brother.name : ''}`)
                .concat(studentWeeks.map(w => `• ${shortDate(w.date)}: ${w.count} student name(s) (Bible reading / student parts)`));
            const shown = lines.slice(0, 15).join('\n') + (lines.length > 15 ? `\n…and ${lines.length - 15} more` : '');
            if (!confirm(`Remove ${total} part(s) from ${weeks.size} no-meeting week(s)?\n\n${shown}\n\nThis clears their names so they don't count in anyone's history.\n(↩ Undo Last restores the grid assignments; cleared student names would need to be re-typed.)`)) return;
            if (gridItems.length) {
                pushAssignmentUndoState();
                const ids = new Set(gridItems.map(g => g.id));
                assignments = assignments.filter(a => !ids.has(a.id));
                saveData();
            }
            if (studentWeeks.length) {
                studentWeeks.forEach(w => clearStudentWeek(w.date));
                saveMeetingEditorData();
            }
            render();
            alert(`Cleared ${total} part(s) from ${weeks.size} no-meeting week(s).`);
        }


        // ==================== v6: pagitan ng mga atas (iwasan ang magkasunod na linggo) ====================
        // Dati, inuuna lang ng ranking ang pinakakaunting total; walang tingin sa nakaraang linggo.
        // Kaya kapag mababa ang total ng isang brother, puwede siyang mapili sa magkasunod na Huwebes.
        // ==================== v11: pagitan ng mga atas (mas mahigpit) ====================
        // (1) "Magkasunod" = magkasunod na PULONG (nilalaktawan ang linggong walang pulong).
        // (2) Parehong "pamilya" ng bahagi: Opening/Closing Prayer = panalangin; CBS conductor/reader = CBS.
        // (3) Kasama ang mga bahagi ng brother sa Students tab (Bible reading, Pagtalakay, iba pang student part).
        // Tier: 0 = walang bahagi sa katabing pulong · 1 = may IBANG bahagi sa katabing pulong
        //       2 = PAREHONG bahagi sa katabing pulong · 3 = may student part na sa MISMONG linggo
        function getSpacingInfo(brotherId, date, type, stuMap) {
            const b = brothers.find(x => x.id === brotherId);
            stuMap = stuMap || studentTabPartsByName();
            const prev = adjacentMeeting(date, -1), next = adjacentMeeting(date, 1);
            const prev2 = prev ? adjacentMeeting(prev, -1) : null, next2 = next ? adjacentMeeting(next, 1) : null;
            const mine = assignments.filter(a => a.brotherId === brotherId && a.date !== date && !isNoMeetingWeek(a.date));
            const stu = (b && stuMap[normalizeBrotherName(b.name)]) || [];
            const fam = partFamily(type);
            const near = d => d === prev || d === next;
            const when = d => `${d < date ? 'the meeting before' : 'the meeting after'} (${shortDate(d)})`;
            const sameAdj = mine.filter(a => near(a.date) && partFamily(a.type) === fam);
            const adjGrid = mine.filter(a => near(a.date));
            const adjStu = stu.filter(s => near(s.date));
            const sameWeekStu = stu.filter(s => s.date === date);
            const sameNear = mine.filter(a => (a.date === prev2 || a.date === next2) && partFamily(a.type) === fam);
            const notes = [];
            let tier = 0, penalty = 0;
            if (sameWeekStu.length) {
                tier = 3; penalty += 60;
                notes.push(`Already has a student part this week: ${sameWeekStu[0].label}`);
            }
            if (sameAdj.length) {
                tier = Math.max(tier, 2); penalty += 40;
                notes.push(`Back-to-back: already ${typeLabel(sameAdj[0].type)} ${when(sameAdj[0].date)}`);
            } else if (adjGrid.length || adjStu.length) {
                tier = Math.max(tier, 1); penalty += 15;
                if (adjGrid.length) notes.push(`Has a part ${when(adjGrid[0].date)}: ${typeLabel(adjGrid[0].type)}`);
                if (adjStu.length) notes.push(`Has a student part ${when(adjStu[0].date)}: ${adjStu[0].label}`); // v16: ipakita pareho
            }
            if (sameNear.length) { penalty += 15; notes.push(`${typeLabel(sameNear[0].type)} 2 meetings ${sameNear[0].date < date ? 'before' : 'after'} (${shortDate(sameNear[0].date)})`); }
            // v18: pareho ang huli/susunod niyang bahagi (≤ 8 linggo, walang ibang bahagi sa pagitan)
            const mr = monthRepeatOf(brotherId, date, type);
            if (mr) { penalty += 10; notes.push(`Same part as his ${mr.date < date ? 'last' : 'next'} one: ${typeLabel(mr.type)} (${shortDate(mr.date)}, ${weeksBetween(mr.date, date)} wks ${mr.date < date ? 'before' : 'after'})`); }
            return { tier, penalty, notes, monthRep: mr ? 1 : 0 };
        }
        function confirmSpacing(brotherId, date, type) {
            const sp = getSpacingInfo(brotherId, date, type);
            if (sp.tier < 2) return true;
            const b = brothers.find(x => x.id === brotherId);
            const q = sp.tier === 3 ? `Give him ${typeLabel(type)} the same week anyway?` : `Assign ${typeLabel(type)} in consecutive meetings anyway?`;
            return confirm(`${b ? b.name : 'This brother'} — ${sp.notes[0]}.\n\n${q}`);
        }

        // Mga dating atas na magkasunod na linggo, parehong atas (mula ngayong linggo pataas)
        // Lahat ng magkasunod na pulong (mula ngayong linggo) kung saan may bahagi ang iisang brother sa dalawa —
        // parehong bahagi ('same') o magkaibang bahagi ('adjacent'), kasama ang Students tab.
        function findSpacingIssues() {
            const fromThu = thursdayOfWeek(manilaTodayISO());
            const stuMap = studentTabPartsByName();
            const out = [];
            brothers.forEach(b => {
                const items = assignments.filter(a => a.brotherId === b.id && a.date >= fromThu && !isNoMeetingWeek(a.date))
                    .map(a => ({ date: a.date, src: 'grid', id: a.id, type: a.type, label: typeLabel(a.type) }))
                    .concat((stuMap[normalizeBrotherName(b.name)] || []).filter(s => s.date >= fromThu)
                        .map(s => ({ date: s.date, src: 'stu', label: s.label })));
                const dates = [...new Set(items.map(x => x.date))].sort();
                dates.forEach(d1 => {
                    const d2 = adjacentMeeting(d1, 1);
                    if (!d2 || !dates.includes(d2)) return;
                    const A = items.filter(x => x.date === d1), C = items.filter(x => x.date === d2);
                    const same = A.some(x => x.src === 'grid' && C.some(y => y.src === 'grid' && partFamily(y.type) === partFamily(x.type)));
                    out.push({ brother: b, d1, d2, kind: same ? 'same' : 'adjacent', first: A, second: C });
                });
            });
            return out.sort((x, y) => (x.kind === 'same' ? 0 : 1) - (y.kind === 'same' ? 0 : 1) || x.d1.localeCompare(y.d1));
        }
        // ==================== v45: per-issue accepted warnings (close = accept this specific one) ====================
        // Ang pagsasara ng isang babala = "sadya ko ito, tanggap ko na." Iniimbak ang eksaktong isyu (fingerprint),
        // hindi ang buong set. Hindi na ito babalik maliban kung gagawa ka ng BAGONG magkasunod/ulit. Auto-cleanup:
        // kapag naresolba na ang isang isyu, aalisin sa tinanggap para kapag inulit sa hinaharap, mag-wawarning muli.
        function getAcceptedWarnings() {
            try { return new Set(JSON.parse(localStorage.getItem('nc_acceptedWarnings') || '[]')); } catch (e) { return new Set(); }
        }
        function saveAcceptedWarnings(set) { localStorage.setItem('nc_acceptedWarnings', JSON.stringify([...set])); syncMarkDirty(); }
        function acceptWarnings(fps) {
            if (!fps || !fps.length) return;
            const set = getAcceptedWarnings();
            fps.forEach(fp => set.add(fp));
            saveAcceptedWarnings(set);
        }
        function pruneAcceptedWarnings(currentFps, prefixes) {
            const set = getAcceptedWarnings();
            const cur = new Set(currentFps);
            let changed = false;
            [...set].forEach(fp => { if (prefixes.some(p => fp.startsWith(p)) && !cur.has(fp)) { set.delete(fp); changed = true; } });
            if (changed) saveAcceptedWarnings(set);
            return set;
        }
        function acceptedWarningCount() { return getAcceptedWarnings().size; }
        function resetAcceptedWarnings() {
            if (!getAcceptedWarnings().size) { alert('No closed warnings to bring back.'); return; }
            if (!confirm('Bring back every consecutive / repeat-part warning you closed, so you can review them again?')) return;
            localStorage.removeItem('nc_acceptedWarnings');
            render();
        }
        function spacingFp(c) { return `sp|${c.brother.id}|${c.d1}|${c.d2}`; }
        function monthRepeatFp(m) { return `mo|${m.brother.id}|${m.first.date}|${m.second.date}`; }
        function studentIssueFp(x) {
            return x.kind === 'pair'
                ? `st|pair|${[...x.names].sort().join('~')}|${x.thu}`
                : `st|cons|${x.names[0]}|${x.d1}|${x.d2}`;
        }

        function renderSpacingBanner() {
            const listAll = findSpacingIssues();
            const monthsAll = findMonthRepeats();
            // v45: per-issue "accept" — isara mo = tinanggap mo iyong eksaktong iyon; hindi na babalik maliban kung gagawa ka ng bago
            const accepted = pruneAcceptedWarnings(listAll.map(spacingFp).concat(monthsAll.map(monthRepeatFp)), ['sp|', 'mo|']);
            const list = listAll.filter(c => !accepted.has(spacingFp(c)));
            const months = monthsAll.filter(m => !accepted.has(monthRepeatFp(m)));
            if (!list.length && !months.length) return '';
            const same = list.filter(c => c.kind === 'same').length;
            const fmt = c => `${escHtml(c.brother.name)} — ${shortDate(c.d1)} ${c.first.map(x => escHtml(x.label)).join(' + ')} → ${shortDate(c.d2)} ${c.second.map(x => escHtml(x.label)).join(' + ')}`;
            const fmtM = m => `${escHtml(m.brother.name)} — ${escHtml(typeLabel(m.first.type))} ${shortDate(m.first.date)} → ${escHtml(typeLabel(m.second.type))} ${shortDate(m.second.date)}`;
            let h = '<div class="s38-banner banner-closable"><button class="banner-x" title="Accept these — they will not show again unless you make a new one" onclick="dismissSpacingBanner()">✕</button>';
            if (list.length) {
                h += `🔁 <b>${list.length} brother${list.length === 1 ? ' has parts' : 's have parts'} in consecutive meetings</b>` +
                    (same ? ` — ${same} with the <b>same</b> part` : '') + `. Includes Students-tab parts (Bible reading, discussions).
                    <div class="s38-list">${list.slice(0, 5).map(fmt).join(' · ')}${list.length > 5 ? ` · …and ${list.length - 5} more` : ''}</div>`;
            }
            if (months.length) {
                h += `<div${list.length ? ' style="margin-top:6px"' : ''}>📅 <b>${months.length} time${months.length === 1 ? '' : 's'} a brother gets the same part again as his previous one</b> within ${REPEAT_GAP_WEEKS} weeks (e.g. CBS Conductor, then CBS Conductor again). A different part in between is fine; ★ preferred parts are not counted.</div>
                    <div class="s38-list">${months.slice(0, 5).map(fmtM).join(' · ')}${months.length > 5 ? ` · …and ${months.length - 5} more` : ''}</div>`;
            }
            return h + `<button class="btn-primary text-sm" onclick="fixSpacingIssues()">🔁 Spread them out</button></div>`;
        }
        // Papalitan ang PANGALAWANG linggo ng pinakamungkahing brother na walang bahagi sa katabing linggo.
        // Sinusunod pa rin ang elder-only, eligibility, special weeks, at monthly limit (dahil getSuggestionsForSlot).
        // Papalitan ang isang atas sa Assignments tab sa bawat pares ng brother na walang bahagi sa katabing pulong.
        // Hindi ginagalaw: ang kasalukuyang linggo (naibigay na), at ang Students tab.
        // Sinusunod pa rin: elder-only, "Brother" = CBS Reader, eligibility, special weeks, at 3 bawat buwan.
        function fixSpacingIssues() {
            const accepted = getAcceptedWarnings();
            const list = findSpacingIssues().filter(c => !accepted.has(spacingFp(c)));
            if (!list.length && !findMonthRepeats().filter(m => !accepted.has(monthRepeatFp(m))).length) { alert(`No brother has parts in consecutive meetings, or the same part again within ${REPEAT_GAP_WEEKS} weeks, from this week onward (accepted ones are skipped).`); return; }
            const thisThu = thursdayOfWeek(manilaTodayISO());
            const original = JSON.parse(JSON.stringify(assignments));
            const plan = [];
            const stillPaired = (bid, d1, d2) => {
                const b = brothers.find(x => x.id === bid), stuMap = studentTabPartsByName();
                const has = d => assignments.some(a => a.brotherId === bid && a.date === d) ||
                    (stuMap[normalizeBrotherName(b.name)] || []).some(s => s.date === d);
                return has(d1) && has(d2);
            };
            list.forEach(c => {
                if (!stillPaired(c.brother.id, c.d1, c.d2)) return; // naayos na ng naunang palit
                // mas gusto ang mas huling linggo; huwag galawin ang kasalukuyang linggo
                const targets = [...c.second, ...c.first].filter(x => x.src === 'grid' && x.date > thisThu);
                for (const t of targets) {
                    const a = assignments.find(x => x.id === t.id);
                    if (!a || a.brotherId !== c.brother.id) continue;
                    const pamIdx = a.type === 'Pamumuhay' ? pamIndexOf(a) : -1; // v62
                    const needElder = a.type === 'Pamumuhay' ? isElderLivingSlot(a.date, pamIdx) : requiresElder(a.date, a.type);
                    const keep = a.brotherId;
                    a.brotherId = '__vacant__';
                    const taken = new Set(assignments.filter(x => x.date === a.date && x.id !== a.id).map(x => x.brotherId));
                    const okS = s => s.tier === 0 && !taken.has(s.brother.id) && s.brother.id !== keep &&
                        (!needElder || getBrotherCategory(s.brother) === 'Elder');
                    const sugg = getSuggestionsForSlot(a.date, a.type) || [];
                    const pick = sugg.find(s => okS(s) && !s.monthRep) || sugg.find(okS); // v16: iwasan ding gumawa ng bagong ulit-buwan
                    if (pick) {
                        a.brotherId = pick.brother.id;
                        plan.push({ id: a.id, date: a.date, label: typeLabel(a.type), from: c.brother, to: pick.brother, kind: c.kind });
                        return;
                    }
                    a.brotherId = keep;
                }
                plan.push({ kind: c.kind, from: c.brother, d1: c.d1, d2: c.d2, to: null });
            });
            // v16: parehong bahagi sa magkasunod na buwan (pagkatapos ayusin ang magkasunod na pulong)
            let monthStuck = [];
            for (let round = 0; round < 3; round++) {
            monthStuck = [];
            let fixedThisRound = 0;
            findMonthRepeats().filter(m => !accepted.has(monthRepeatFp(m))).forEach(m => {
                const cur = assignments.find(x => x.id === m.second.id);
                if (!cur || cur.brotherId !== m.brother.id || !monthRepeatOf(m.brother.id, cur.date, cur.type)) return; // naayos na
                const targets = [m.second, m.first].filter(x => x.date > thisThu);
                for (const t of targets) {
                    const a = assignments.find(x => x.id === t.id);
                    if (!a || a.brotherId !== m.brother.id) continue;
                    const pamIdx = a.type === 'Pamumuhay' ? pamIndexOf(a) : -1; // v62
                    const needElder = a.type === 'Pamumuhay' ? isElderLivingSlot(a.date, pamIdx) : requiresElder(a.date, a.type);
                    const keep = a.brotherId;
                    a.brotherId = '__vacant__';
                    const taken = new Set(assignments.filter(x => x.date === a.date && x.id !== a.id).map(x => x.brotherId));
                    const pick = (getSuggestionsForSlot(a.date, a.type) || []).find(s =>
                        s.tier === 0 && !s.monthRep && !taken.has(s.brother.id) && s.brother.id !== keep &&
                        (!needElder || getBrotherCategory(s.brother) === 'Elder'));
                    if (pick) {
                        a.brotherId = pick.brother.id;
                        plan.push({ id: a.id, date: a.date, label: typeLabel(a.type), from: m.brother, to: pick.brother, kind: 'month' });
                        fixedThisRound++;
                        return;
                    }
                    a.brotherId = keep;
                }
                monthStuck.push(m);
            });
            if (!fixedThisRound) break;
            }
            assignments = original; // preview lang
            // kung dalawang beses napalitan ang iisang atas, ang huling palit ang masusunod
            const lastById = {};
            plan.filter(p => p.to).forEach(p => { lastById[p.id] = p; });
            const firstFrom = {};
            plan.filter(p => p.to).forEach(p => { if (!firstFrom[p.id]) firstFrom[p.id] = p.from; });
            const changes = Object.values(lastById).map(p => ({ ...p, from: firstFrom[p.id] })).filter(p => p.from.id !== p.to.id)
                .sort((x, y) => x.date.localeCompare(y.date));
            const stuck = plan.filter(p => !p.to);
            if (!changes.length) {
                alert(`No replacement found without creating new back-to-back parts.` +
                    (stuck.length ? `\n\n${stuck.length} pair(s) need a manual look (e.g. this week, or a Students-tab part).` : '') + mStuckTxt);
                return;
            }
            const lines = changes.map(p => `• ${shortDate(p.date)} ${p.label}: ${p.from.name} → ${p.to.name}${p.kind === 'same' ? '  (same part back-to-back)' : p.kind === 'month' ? '  (same part as his last one)' : ''}`);
            const shown = lines.slice(0, 18).join('\n') + (lines.length > 18 ? `\n…and ${lines.length - 18} more` : '');
            const stuckTxt = stuck.length ? `\n\n${stuck.length} pair(s) stay as they are — no suitable brother, or only this week's / a Students-tab part could change:\n` +
                stuck.slice(0, 6).map(p => `   ${p.from.name}: ${shortDate(p.d1)} & ${shortDate(p.d2)}`).join('\n') : '';
            const mStuckTxt = monthStuck.length ? `\n\n${monthStuck.length} repeated-part pair(s) stay — no other brother is free for that part without a new back-to-back:\n` +
                monthStuck.slice(0, 6).map(m => `   ${m.brother.name}: ${typeLabel(m.second.type)} ${shortDate(m.first.date)} & ${shortDate(m.second.date)}`).join('\n') : '';
            if (!confirm(`Spread out ${changes.length} assignment(s)? Each new brother has no part in the meetings before or after, and not the same part as his previous or next one.\nThis week's assignments are not changed.\n\n${shown}${stuckTxt}${mStuckTxt}\n\nYou can undo with ↩ Undo Last. Re-export the S-140 for any month that changed.`)) return;
            pushAssignmentUndoState();
            changes.forEach(p => { const a = assignments.find(x => x.id === p.id); if (a) a.brotherId = p.to.id; });
            saveData();
            render();
            alert(`Spread out ${changes.length} assignment(s).` + (stuck.length + monthStuck.length ? `\n${stuck.length + monthStuck.length} pair(s) left for you to adjust.` : ''));
        }

        // ==================== v9: S-89 assignment slips (PDF sa ibabaw ng S-89_E.pdf) ====================
        // Ang S-89_E.pdf ay naka-embed (lib/s89-base.js) at isinusulat ang mga pangalan sa ibabaw nito gamit ang pdf-lib.
        // 4 na slip bawat Letter page, may cut lines. Estudyante lang ang binibigyan ng slip (nakasulat ang assistant).
        const S89_W = 241, S89_H = 320;                       // laki ng S-89_E page (pt)
        const S89_FIELDS = {                                   // x = simula ng linya, y = baseline (mula sa ibaba), max = lapad
            name:      { x: 53, y: 267.8, max: 174 },
            assistant: { x: 73, y: 244.5, max: 154 },
            date:      { x: 47, y: 221.2, max: 180 },
            part:      { x: 67, y: 197.9, max: 160 }
        };
        const S89_MAIN_HALL = { x: 29.8, y: 148.0 };           // gitna ng checkbox ng "Main hall"
        const S89_LATE_DAYS = 21;                              // S-38: 3 linggo o higit pa bago ang pagganap

        function daysUntil(dateStr) {
            return Math.round((new Date(dispISO(dateStr) + 'T12:00:00+08:00') - new Date(manilaTodayISO() + 'T12:00:00+08:00')) / 86400000);
        }
        function partNumberOf(title, fallback) {
            const m = (title || '').match(/^\s*(\d+)\./);
            return m ? parseInt(m[1], 10) : fallback;
        }

        // Lahat ng slip para sa isang buwan (Bible reading + student parts na may pangalan, hindi kasama ang Pagtalakay)
        // v69: mga slip ng isang linggo (slot = 'bible' o index ng ministry part)
        function collectS89SlipsForWeek(thu) {
            const slips = [], missing = [];
            const md = meetingEditorData[getMeetingEditorKey(thu)] || {};
            const add = (slot, no, title, student, assistant) => slips.push({ thu, slot, partNo: no, title, student, assistant, days: daysUntil(thu) });
            const bible = (md.bibleReadingName || '').trim();
            if (bible) add('bible', 3, 'Pagbabasa ng Bibliya', bible, '');
            else missing.push({ slot: 'bible', text: `${shortDate(thu)} #3 Bible Reading` });
            (md.ministryParts || []).forEach((part, i) => {
                const kind = getPartKind(part);
                if (isLeaderKind(kind) || !STUDENT_KINDS[kind]?.student) return;
                const no = partNumberOf(part.title, 4 + i);
                const stu = (part.name || '').trim();
                if (!stu) { missing.push({ slot: i, text: `${shortDate(thu)} #${no} ${STUDENT_KINDS[kind].short}` }); return; }
                const asst = STUDENT_KINDS[kind].assistant ? (part.assistant || '').trim() : '';
                if (STUDENT_KINDS[kind].assistant && !asst) missing.push({ slot: i, text: `${shortDate(thu)} #${no} assistant`, assistantOnly: true });
                add(i, no, titleText(part.title) || STUDENT_KINDS[kind].label, stu, asst);
            });
            return { slips, missing };
        }
        function collectS89Slips(year, month) {
            const fromThu = thursdayOfWeek(manilaTodayISO());
            const slips = [], missing = [];
            let pastWeeks = 0, noMeetingWeeks = 0;
            getThursdaysForMonthByWeekStart(year, month).forEach(thu => {
                if (isNoMeetingWeek(thu)) { noMeetingWeeks++; return; }
                if (thu < fromThu) { pastWeeks++; return; }
                const wk = collectS89SlipsForWeek(thu);
                slips.push(...wk.slips);
                missing.push(...wk.missing.map(m => m.text));
            });
            slips.sort((a, b) => a.thu.localeCompare(b.thu) || a.partNo - b.partNo);
            return { slips, missing, pastWeeks, noMeetingWeeks };
        }

        function base64ToBytes(b64) {
            const bin = atob(b64);
            const out = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
            return out;
        }

        // Helvetica (WinAnsi) — alisin ang mga titik na hindi nito kaya para hindi pumalya ang export
        function s89SafeText(font, text) {
            const t = String(text || '').replace(/\s+/g, ' ').trim();
            try { font.encodeText(t); return t; } catch (e) {}
            const plain = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            try { font.encodeText(plain); return plain; } catch (e) {}
            return plain.replace(/[^\x20-\x7E]/g, '?');
        }
        function s89FitText(font, text, max, size = 10, min = 6.5) {
            let t = s89SafeText(font, text), s = size;
            while (s > min && font.widthOfTextAtSize(t, s) > max) s -= 0.5;
            if (font.widthOfTextAtSize(t, s) > max) {
                while (t.length > 1 && font.widthOfTextAtSize(t + '…', s) > max) t = t.slice(0, -1);
                t = t.trimEnd() + '…';
            }
            return { t, s };
        }

        // v37: isa-isang JPEG slip sa natural na laki ng S-89 (sa ibabaw ng naka-embed na form image, lib/s89-image.js)
        let _s89ImgPromise = null;
        function loadS89Image() {
            if (_s89ImgPromise) return _s89ImgPromise;
            _s89ImgPromise = new Promise((resolve, reject) => {
                if (typeof S89_IMG_B64 === 'undefined') { reject(new Error('The S-89 form image (lib/s89-image.js) did not load. Please refresh the page.')); return; }
                const img = new Image();
                img.onload = () => resolve(img);
                img.onerror = () => reject(new Error('Could not load the S-89 form image.'));
                img.src = 'data:image/png;base64,' + S89_IMG_B64;
            });
            return _s89ImgPromise;
        }
        // Ligtas na filename (ISO-date para maayos ang pagkakasunod-sunod, + part no. + pangalan)
        // v69: unahan ng filename ng isang bahagi (petsa + numero) — para mapalitan ang lumang slip kapag iba na ang estudyante
        function s89FilePrefix(slip) { return `S-89 ${dispISO(slip.thu)} #${slip.partNo} `; }
        function s89FileName(slip) {
            const who = (slip.student || 'TBA').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim() || 'TBA';
            return `S-89 ${dispISO(slip.thu)} #${slip.partNo} ${who}.jpg`; // v68: petsa ng pulong
        }
        // Isang slip -> JPEG Blob (natural na laki ng S-89, ang image ang background)
        async function buildS89Jpeg(slip, img) {
            const W = (typeof S89_IMG_W !== 'undefined' ? S89_IMG_W : img.naturalWidth);
            const H = (typeof S89_IMG_H !== 'undefined' ? S89_IMG_H : img.naturalHeight);
            const canvas = document.createElement('canvas');
            canvas.width = W; canvas.height = H;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
            ctx.drawImage(img, 0, 0, W, H);
            ctx.fillStyle = '#15151f';
            ctx.textBaseline = 'alphabetic';
            // Ang S89_FIELDS/S89_MAIN_HALL ay nasa 241x320 na logical space; i-scale sa pixel ng image.
            const SX = W / S89_W, SY = H / S89_H;
            const setFont = (px, bold) => { ctx.font = `${bold ? 'bold ' : ''}${px}px Helvetica, Arial, sans-serif`; };
            const write = (field, text, bold, size) => {
                if (!text) return;
                const F = S89_FIELDS[field];
                const maxPx = F.max * SX, min = 6.5 * SX;
                let t = String(text).replace(/\s+/g, ' ').trim(), s = (size || 10) * SX;
                setFont(s, bold);
                while (s > min && ctx.measureText(t).width > maxPx) { s -= 0.5 * SX; setFont(s, bold); }
                if (ctx.measureText(t).width > maxPx) {
                    while (t.length > 1 && ctx.measureText(t + '…').width > maxPx) t = t.slice(0, -1);
                    t = t.trimEnd() + '…'; setFont(s, bold);
                }
                ctx.fillText(t, F.x * SX, (S89_H - F.y) * SY);
            };
            write('name', slip.student, true, 10.5);
            write('assistant', slip.assistant, false, 10);
            // v47: week range (tugma sa S-140) imbes na specific na petsa — mas madaling hanapin, lalo na't hindi Huwebes ang pulong
            write('date', s140WeekLabel(slip.thu), false, 10);
            write('part', `${slip.partNo} — ${slip.title}`, false, 10);
            // ☒ Main hall (walang auxiliary class)
            const cx = S89_MAIN_HALL.x * SX, cy = (S89_H - S89_MAIN_HALL.y) * SY, r = 3.2 * SX;
            ctx.strokeStyle = '#15151f'; ctx.lineWidth = Math.max(1.5, 1.2 * SX); ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(cx - r, cy - r); ctx.lineTo(cx + r, cy + r);
            ctx.moveTo(cx - r, cy + r); ctx.lineTo(cx + r, cy - r);
            ctx.stroke();
            return await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.92));
        }

        async function exportS89Slips() {
            loadMeetingEditorData();
            const [year, month] = document.getElementById('monthSelect').value.split('-').map(Number);
            const label = new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
            const { slips, missing, pastWeeks, noMeetingWeeks } = collectS89Slips(year, month);
            if (!slips.length) {
                alert(`No S-89 slips to make for ${label}.` +
                    (pastWeeks ? `\n${pastWeeks} past week(s) were skipped.` : '') +
                    (missing.length ? `\n${missing.length} student slot(s) still have no name — assign them first.` : ''));
                return;
            }
            await prepSaveFolder('schedule'); // v71: bago ang tanong at ang paggawa ng mga slip
            const late = slips.filter(s => s.days < S89_LATE_DAYS);
            const notes = [];
            if (late.length) {
                const byWeek = {};
                late.forEach(s => { byWeek[s.thu] = (byWeek[s.thu] || 0) + 1; });
                notes.push(`⏰ ${late.length} slip(s) are less than 3 weeks before the meeting (S-38) — hand these out first:\n   ` +
                    Object.entries(byWeek).map(([d, n]) => `${shortDate(d)} (${n}, in ${daysUntil(d)} day${daysUntil(d) === 1 ? '' : 's'})`).join(', '));
            }
            if (missing.length) notes.push(`⚠ ${missing.length} slot(s) without a name (no slip): ${missing.slice(0, 6).join(', ')}${missing.length > 6 ? '…' : ''}`);
            if (pastWeeks) notes.push(`${pastWeeks} past week(s) skipped.`);
            if (noMeetingWeeks) notes.push(`${noMeetingWeeks} no-meeting week(s) skipped.`);
            const pages = Math.ceil(slips.length / 4);
            if (!confirm(`Make ${slips.length} S-89 slip(s) for ${label} — one JPEG each.\n\n${notes.join('\n\n')}${notes.length ? '\n\n' : ''}Each slip is a separate image at the natural S-89 size, saved to the "S-89\\${monthFolderName(year, month)}" folder inside your schedule folder — ready to send straight to Messenger (no download needed on their end).`)) return;
            try {
                const img = await loadS89Image();
                const files = [];
                for (const sl of slips) {
                    const blob = await buildS89Jpeg(sl, img);
                    files.push({ name: s89FileName(sl), blob });
                }
                // v56: isa-isang JPEG, sa schedule\S-89\<buwan> (hal. schedule\S-89\2026-11 November)
                const res = await saveManyToSchedulePath(['S-89', monthFolderName(year, month)], files, slips.map(s89FilePrefix));
                if (res.where === 'folder') {
                    alert(`Saved ${res.saved} S-89 slip(s) as JPEG to the "${res.folder}" folder.` + (res.removed ? `\nRemoved ${res.removed} old slip(s) for the same parts.` : ''));
                } else {
                    alert(`Downloaded ${files.length} S-89 slip(s) as JPEG to your Downloads folder.${res.error ? '\n\n(' + res.error + ')' : ''}`);
                }
            } catch (e) {
                alert('Error making the S-89 slips: ' + e.message);
            }
        }

        // ==================== v70: mensahe sa mismong page (hindi umaasa sa pop-up ng browser) ====================
        function appToast(msg, kind, ms) {
            let box = document.getElementById('appToastBox');
            if (!box) {
                box = document.createElement('div');
                box.id = 'appToastBox';
                box.className = 'app-toast-box';
                document.body.appendChild(box);
            }
            const t = document.createElement('div');
            t.className = 'app-toast app-toast-' + (kind || 'info');
            t.innerHTML = `<div class="app-toast-msg">${escHtml(String(msg)).replace(/\n/g, '<br>')}</div><button class="app-toast-x" title="Close">✕</button>`;
            t.querySelector('.app-toast-x').onclick = () => t.remove();
            box.appendChild(t);
            if (ms !== 0) setTimeout(() => t.remove(), ms || 9000);
            return t;
        }
        // v71: kapag hinaharangan ng browser ang mga pop-up ng page (alert/confirm) — hal. pagkatapos i-check ang
        //      "Prevent this page from creating additional dialogs" — ipakita ang mensahe sa page at sabihin kung paano ayusin.
        const _nativeAlert = window.alert ? window.alert.bind(window) : null;
        const _nativeConfirm = window.confirm ? window.confirm.bind(window) : null;
        let _dialogsBlockedWarned = false;
        function warnDialogsBlocked() {
            if (_dialogsBlockedWarned) return;
            _dialogsBlockedWarned = true;
            appToast('⚠ Your browser is blocking pop-up messages from this app, so questions are cancelled automatically.\nFix: close this app tab/window completely and open the app again.', 'err', 0);
        }
        if (_nativeAlert) window.alert = function (msg) {
            const t0 = performance.now();
            try { _nativeAlert(msg); } catch (e) {}
            if (performance.now() - t0 < 40) { warnDialogsBlocked(); appToast(String(msg), 'info', 20000); }
        };
        if (_nativeConfirm) window.confirm = function (msg) {
            const t0 = performance.now();
            let r = false;
            try { r = _nativeConfirm(msg); } catch (e) {}
            if (!r && performance.now() - t0 < 40) { warnDialogsBlocked(); appToast('Cancelled (the browser blocked the question):\n' + String(msg).split('\n')[0], 'warn', 20000); }
            return r;
        };
        // v70: anumang error na hindi nasalo ay ipapakita (dati, tahimik lang — "walang nangyayari")
        window.addEventListener('error', e => { try { appToast('⚠ App error: ' + (e.message || e.error || 'unknown'), 'err', 0); } catch (_) {} });
        window.addEventListener('unhandledrejection', e => { try { appToast('⚠ App error: ' + ((e.reason && e.reason.message) || e.reason || 'unknown'), 'err', 0); } catch (_) {} });

        // v69/v70: S-89 para sa isang linggo (slot === undefined) o isang bahagi lang (estudyante + partner).
        // v70: walang pop-up na tanong (ikaw mismo ang pumindot sa bahagi/linggo); ang paalala at resulta ay nasa mensahe sa page.
        async function exportS89For(thu, slot, btn) {
            const oneSlot = slot !== undefined && slot !== null && slot !== '';
            const oldTxt = btn ? btn.textContent : '';
            if (btn) { if (btn.disabled) return; btn.disabled = true; btn.textContent = '⏳'; }
            let working = null;
            try {
                loadMeetingEditorData();
                const when = `${meetingDayName(thu)}, ${shortDate(thu)}`;
                if (isNoMeetingWeek(thu)) { appToast(`${weekRangeLabel(thu)} has no meeting — no S-89 slips.`, 'warn'); return; }
                const wk = collectS89SlipsForWeek(thu);
                const want = x => !oneSlot || String(x.slot) === String(slot);
                const slips = wk.slips.filter(want);
                const missing = wk.missing.filter(want);
                if (!slips.length) {
                    appToast(oneSlot ? `This part has no student yet (${when}). Choose a student first.`
                                     : `No S-89 slips to make for ${when} — no student names yet.`, 'warn');
                    return;
                }
                const notes = [];
                const d = daysUntil(thu);
                if (d < 0) notes.push(`This meeting was ${-d} day(s) ago.`);
                else if (d < S89_LATE_DAYS) notes.push(`⏰ Only ${d} day${d === 1 ? '' : 's'} before the meeting — hand it out right away (S-38: 3 weeks ahead).`);
                if (missing.length) notes.push(`⚠ No name yet (no slip): ${missing.map(m => m.text).join(', ')}`);
                const list = slips.map(sl => `• #${sl.partNo} ${sl.student}${sl.assistant ? ' & ' + sl.assistant : ''}`).join('\n');
                await prepSaveFolder('schedule'); // v71: hingi muna ng pahintulot, saka gawa ng slip
                working = appToast(`Making ${slips.length} S-89 slip(s) for ${when}…`, 'info', 0);
                const img = await loadS89Image();
                const files = [];
                for (const sl of slips) files.push({ name: s89FileName(sl), blob: await buildS89Jpeg(sl, img) });
                const mon = addDaysISO(thu, -3); // buwan ng linggo = buwan ng Lunes (gaya ng S-140)
                const res = await saveManyToSchedulePath(['S-89', monthFolderName(+mon.slice(0, 4), +mon.slice(5, 7))], files, slips.map(s89FilePrefix));
                if (working) { working.remove(); working = null; }
                const tail = (notes.length ? '\n\n' + notes.join('\n') : '');
                if (res.where === 'folder') {
                    appToast(`✅ Saved ${res.saved} S-89 slip(s) for ${when} to "${res.folder}":\n${list}` +
                        (res.removed ? `\n\nReplaced ${res.removed} old slip(s) for the same part(s).` : '') + tail, 'ok', 15000);
                } else {
                    appToast(`✅ Downloaded ${files.length} S-89 slip(s) for ${when} to your Downloads folder:\n${list}` +
                        (res.error ? `\n\n(Could not save to the schedule folder: ${res.error})` : '') + tail, 'ok', 15000);
                }
            } catch (e) {
                appToast('⚠ Error making the S-89 slip(s): ' + (e && e.message ? e.message : e), 'err', 0);
            } finally {
                if (working) working.remove();
                if (btn) { btn.disabled = false; btn.textContent = oldTxt; }
            }
        }

        // ==================== v9: Fairness dashboard ====================
        let fairState = { view: 'students', months: 6, includeFuture: true, gender: 'all', sort: 'waiting', brSort: 'total', weekend: true, sgSort: 'waiting', sgPick: null, sgUndo: null };
        const FAIR_WAIT_WEEKS = 8;

        function setFair(field, value) {
            fairState[field] = field === 'months' ? parseInt(value, 10) : (field === 'includeFuture' || field === 'weekend') ? !!value : value;
            if (field === 'view' || field === 'months') fairState.sgPick = null;
            renderFairnessView();
        }
        function fairPeriod() {
            const today = manilaTodayISO();
            const d = new Date(today + 'T12:00:00+08:00');
            d.setMonth(d.getMonth() - fairState.months);
            const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            return { today, from, to: fairState.includeFuture ? '9999-12-31' : today };
        }
        function fairCard(value, label, tone) {
            return `<div class="fair-card ${tone || ''}"><div class="fair-card-v">${value}</div><div class="fair-card-l">${label}</div></div>`;
        }
        function fairBar(value, max, tone) {
            const pct = max ? Math.max(4, Math.round(value / max * 100)) : 0;
            return `<div class="fair-bar"><span class="fair-bar-fill ${tone || ''}" style="width:${value ? pct : 0}%"></span><b>${value}</b></div>`;
        }

        // ==================== v82: Students grid (Fairness tab) — lahat ng estudyante × linggo ====================
        const STU_CLOSE_WEEKS = 4;   // dalawang bahagi (anumang papel) na ≤ ganito karaming linggo ang pagitan = "sobrang lapit"
        const SG_STYLE = {
            BR: { bg: '#FEF3C7', fg: '#92400E', label: 'Bible Reading' },
            ST: { bg: '#BE8900', fg: '#FFFFFF', label: 'Student part' },
            AS: { bg: '#FFFFFF', fg: '#92400E', label: 'Assistant' }
        };
        function studentGridPool() {
            return people.filter(p => p.active !== false && p.gender && (p.atas !== 'Elder' || studentSettings.includeElders))
                .filter(p => fairState.gender === 'all' || p.gender === fairState.gender);
        }
        // { [pid]: { [thu]: [ {code, role, slot, kind, title, partnerId} ] } } — mula sa Students tab (hindi kasama ang discussion)
        function studentGridCells() {
            const out = {};
            const put = (pid, thu, e) => { if (!pid) return; ((out[pid] = out[pid] || {})[thu] = out[pid][thu] || []).push(e); };
            Object.keys(meetingEditorData).forEach(key => {
                const m = key.match(/^week_(\d{4}-\d{2}-\d{2})$/);
                const md = meetingEditorData[key];
                if (!m || !md || typeof md !== 'object' || isNoMeetingWeek(m[1])) return;
                const thu = m[1];
                const br = md.bibleReadingId || findPersonByName(md.bibleReadingName)?.id;
                put(br, thu, { code: 'BR', role: 'student', slot: 'bible', kind: 'bible', title: 'Pagbabasa ng Bibliya' });
                (md.ministryParts || []).forEach((pt, i) => {
                    const kind = getPartKind(pt);
                    if (isLeaderKind(kind) || !STUDENT_KINDS[kind]?.student) return;
                    const sid = pt.studentId || findPersonByName(pt.name)?.id || '';
                    const aid = STUDENT_KINDS[kind].assistant ? (pt.assistantId || findPersonByName(pt.assistant)?.id || '') : '';
                    const title = `#${partNumberOf(pt.title, 4 + i)} ${titleText(pt.title) || STUDENT_KINDS[kind].label}`;
                    put(sid, thu, { code: 'ST', role: 'student', slot: i, kind, title, partnerId: aid });
                    put(aid, thu, { code: 'AS', role: 'assistant', slot: i, kind, title, partnerId: sid });
                });
            });
            return out;
        }
        function studentGridWeeks(from, to) {
            const keys = Object.keys(meetingEditorData).map(k => (k.match(/^week_(\d{4}-\d{2}-\d{2})$/) || [])[1]).filter(Boolean);
            const named = keys.filter(d => { const md = meetingEditorData[getMeetingEditorKey(d)] || {};
                return (md.bibleReadingName || '').trim() || (md.ministryParts || []).some(p => (p.name || '').trim() || (p.assistant || '').trim()); });
            if (!named.length) return [];
            let start = thursdayOfWeek(from > named.sort()[0] ? from : named[0]);
            const lastNamed = named.sort()[named.length - 1];
            const thisThu = thursdayOfWeek(manilaTodayISO());
            let end = to === '9999-12-31' ? (lastNamed > thisThu ? lastNamed : thisThu) : thursdayOfWeek(to);
            const weeks = [];
            for (let d = start; d <= end && weeks.length < 80; d = addDaysISO(d, 7)) weeks.push(d);
            return weeks;
        }
        function renderStudentGrid(today, from, to) {
            if (!people.length) return '<div class="stu-empty">The roster is empty. Add people in the Students tab Roster first.</div>';
            const weeks = studentGridWeeks(from, to);
            if (!weeks.length) return '<div class="stu-empty">No student parts yet. Assign them in the 🎓 Students tab.</div>';
            const cells = studentGridCells();
            const pool = studentGridPool();
            const thisThu = thursdayOfWeek(today);
            const wSet = new Set(weeks);
            // grid (brother) parts ng mga nasa pool — pang-paliwanag lang (hindi bilang)
            const gridOf = {};
            brothers.forEach(b => { const p = findRosterPersonForBrother(b); if (!p) return;
                assignments.filter(a => a.brotherId === b.id && wSet.has(a.date) && !isNoMeetingWeek(a.date))
                    .forEach(a => ((gridOf[p.id] = gridOf[p.id] || {})[a.date] = gridOf[p.id][a.date] || []).push(a.type)); });
            const allMine = pid => Object.keys(cells[pid] || {}).sort();
            const rows = pool.map(p => {
                const ds = allMine(p.id);
                const inP = ds.filter(d => wSet.has(d));
                const past = ds.filter(d => d <= thisThu), fut = ds.filter(d => d > thisThu);
                const last = past[past.length - 1] || null, next = fut[0] || null;
                const close = new Set();
                ds.forEach((d, i) => { if (i && weeksBetween(ds[i - 1], d) <= STU_CLOSE_WEEKS) { close.add(d); close.add(ds[i - 1]); } });
                const n = (code) => inP.reduce((s, d) => s + cells[p.id][d].filter(e => e.code === code).length, 0);
                const wait = last ? weeksBetween(last, thisThu) : null;
                const status = !ds.length ? 'none' : !past.length ? 'first' : (!next && wait >= FAIR_WAIT_WEEKS) ? 'long' : '';
                return { p, ds, inP, last, next, close, wait, status, st: n('ST'), as: n('AS'), br: n('BR') };
            });
            const sorters = {
                waiting: (a, b) => (!!a.next - !!b.next) || ((b.wait ?? 9999) - (a.wait ?? 9999)) || personLabel(a.p).localeCompare(personLabel(b.p)),
                name: (a, b) => personLabel(a.p).localeCompare(personLabel(b.p)),
                most: (a, b) => (b.inP.length - a.inP.length) || personLabel(a.p).localeCompare(personLabel(b.p)),
                least: (a, b) => (a.inP.length - b.inP.length) || personLabel(a.p).localeCompare(personLabel(b.p))
            };
            const sortKey = sorters[fairState.sgSort] ? fairState.sgSort : 'waiting';
            const closePairs = rows.reduce((s, r) => s + Math.floor(r.close.size / 2 + (r.close.size % 2 ? 0.5 : 0)), 0);
            const none = rows.filter(r => r.status === 'none').length, first = rows.filter(r => r.status === 'first').length, long = rows.filter(r => r.status === 'long').length;
            const sopt = (v, l) => `<option value="${v}" ${sortKey === v ? 'selected' : ''}>${l}</option>`;
            const gopt = (v, l) => `<option value="${v}" ${fairState.gender === v ? 'selected' : ''}>${l}</option>`;
            let h = `<div class="fair-cards">
                ${fairCard(pool.length, 'in the student rotation')}
                ${fairCard(none, 'no part at all, nothing scheduled 🔴', none ? 'warn' : 'ok')}
                ${fairCard(first, 'no part yet — first one is scheduled 🟠', first ? 'warn' : 'ok')}
                ${fairCard(long, `waiting ${FAIR_WAIT_WEEKS}+ weeks, nothing scheduled 🟡`, long ? 'warn' : 'ok')}
                ${fairCard(rows.filter(r => r.close.size).length, `with parts ≤ ${STU_CLOSE_WEEKS} weeks apart ⭕`, rows.some(r => r.close.size) ? 'warn' : 'ok')}
            </div>
            <div class="fair-filters">
                <label class="fair-field">Show <select onchange="setFair('gender', this.value)">${gopt('all', 'Everyone')}${gopt('Sister', 'Sisters')}${gopt('Brother', 'Brothers')}</select></label>
                <label class="fair-field">Sort <select onchange="setFair('sgSort', this.value)">${sopt('waiting', 'Waiting longest first')}${sopt('least', 'Fewest parts first')}${sopt('most', 'Most parts first')}${sopt('name', 'Name')}</select></label>
            </div>
            <div class="sg-legend">
                ${Object.entries(SG_STYLE).map(([c, s]) => `<span class="gl-item">${gridChip(c, s.bg, s.fg, 'gchip-stu')}${s.label}</span>`).join('')}
                <span class="gl-item">${gridChip('&nbsp;&nbsp;', '#fff', '#111', 'gchip-b2b')}Another part ≤ ${STU_CLOSE_WEEKS} weeks before/after</span>
                <span class="gl-item"><span class="sg-grid-dot">CH</span>Assignments-tab part (not counted)</span>
                <span class="gl-item"><span class="gl-box gl-now"></span>This week</span>
                <span class="gl-item"><span class="gl-box away-cell" style="width:22px"></span>Not available</span>
                <span class="gl-dim">Click a part from this week on to give it to someone else.</span>
            </div>`;
            if (fairState.sgPick) h += renderStudentGridPicker(fairState.sgPick);
            // header
            const months = [];
            weeks.forEach(d => { const mk = addDaysISO(d, -3).slice(0, 7); const last = months[months.length - 1]; if (last && last.mk === mk) last.n++; else months.push({ mk, n: 1 }); });
            h += `<div class="sg-wrap"><table class="grid-table grid-v14 sg-table"><thead><tr><th class="name-cell" rowspan="2">Name</th>` +
                months.map(m => `<th class="month-header" colspan="${m.n}">${new Date(m.mk + '-15T12:00:00+08:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}</th>`).join('') +
                `<th class="total-head" rowspan="2" title="Student / assistant / Bible reading in the weeks shown">S·A·B</th><th class="total-head" rowspan="2">Last · waiting</th><th class="total-head" rowspan="2">Next</th></tr><tr>` +
                weeks.map(d => `<th class="${d === thisThu ? 'now' : ''}${isNoMeetingWeek(d) ? ' no-mtg' : ''}" title="${meetingDayName(d)}, ${dispISO(d)}${isNoMeetingWeek(d) ? ' — no meeting' : ''}">${+dispISO(d).slice(8)}</th>`).join('') + `</tr></thead><tbody>`;
            const groups = fairState.gender === 'all' ? ['Sister', 'Brother'] : [fairState.gender];
            groups.forEach(g => {
                const rs = rows.filter(r => r.p.gender === g).sort(sorters[sortKey]);
                if (!rs.length) return;
                h += `<tr class="grid-group"><td class="name-cell">${g === 'Sister' ? 'SISTERS' : 'BROTHERS'} <span class="gg-n">${rs.length}</span></td><td colspan="${weeks.length + 3}"></td></tr>`;
                rs.forEach(r => {
                    const icon = r.status === 'none' ? ' 🔴' : r.status === 'first' ? ' 🟠' : r.status === 'long' ? ' 🟡' : '';
                    h += `<tr class="${r.status ? 'sg-row-' + r.status : ''}"><td class="name-cell" title="${escHtml(r.p.atas || '')}${r.p.pioneer ? ' · RP' : ''}">${escHtml(personLabel(r.p))}${r.p.pioneer ? ' <span class="stu-badge">RP</span>' : ''}${r.p.atas === 'MS' ? ' <span class="stu-badge">MS</span>' : ''}${r.p.atas === 'Bible Student' ? ' <span class="stu-badge">Study</span>' : ''}${icon}</td>`;
                    weeks.forEach(d => {
                        const es = (cells[r.p.id] || {})[d] || [];
                        const gp = (gridOf[r.p.id] || {})[d] || [];
                        const aw = personAwayOn(r.p, d);
                        const ring = r.close.has(d) ? ' gchip-b2b' : '';
                        const can = d >= thisThu;
                        const chips = es.map(e => {
                            const st = SG_STYLE[e.code];
                            const partner = e.partnerId ? getPerson(e.partnerId) : null;
                            const tip = `${e.title}${e.code === 'AS' ? ' (assistant)' : ''}${partner ? ` — with ${personLabel(partner)}` : ''}${ring ? ` — ⚠ another part ≤ ${STU_CLOSE_WEEKS} weeks away` : ''}${can ? ' — click to give it to someone else' : ''}`;
                            const chip = gridChip(e.code, st.bg, st.fg, 'gchip-stu' + ring, tip);
                            return can ? `<button type="button" class="sg-chip-btn" title="${escHtml(tip)}" onclick="openStudentGridPick('${d}', ${e.slot === 'bible' ? `'bible'` : e.slot}, '${e.role}', '${r.p.id}')">${chip}</button>` : `<span title="${escHtml(tip)}">${chip}</span>`;
                        }).join('') + gp.map(t => `<span class="sg-grid-dot" title="${escHtml(typeLabel(t))} (Assignments tab)">${gridTypeStyle(t).code}</span>`).join('');
                        h += `<td class="week-cell${d === thisThu ? ' now' : ''}${isNoMeetingWeek(d) ? ' no-mtg' : ''}${aw ? ' away-cell' : ''}" ${aw ? `title="${escHtml(awayText(aw))}"` : ''}>${chips}</td>`;
                    });
                    const lastTxt = r.last ? `${shortDate(r.last)} · ${r.wait === 0 ? 'this wk' : r.wait + ' wk' + (r.wait === 1 ? '' : 's')}` : '<span class="stu-muted">never</span>';
                    h += `<td class="total-cell">${r.st}·${r.as}·${r.br}</td><td class="sg-info">${lastTxt}</td><td class="sg-info">${r.next ? shortDate(r.next) : '<span class="stu-muted">—</span>'}</td></tr>`;
                });
            });
            return h + `</tbody></table></div>`;
        }
        // ---- palitan ang isang bahagi mula sa grid ----
        function openStudentGridPick(thu, slot, role, pid) {
            fairState.sgPick = { thu, slot, role, pid };
            renderFairnessView();
            const el = document.getElementById('sgPicker'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
        }
        function closeStudentGridPick() { fairState.sgPick = null; renderFairnessView(); }
        function studentGridCandidates(pick) {
            const md = getWeekData(pick.thu);
            const cells = studentGridCells();
            const hasAny = pid => Object.keys(cells[pid] || {}).length > 0;
            let ranked;
            if (pick.role === 'assistant') {
                const pt = (md.ministryParts || [])[pick.slot];
                const stu = pt ? (getPerson(pt.studentId) || findPersonByName(pt.name)) : null;
                ranked = stu ? rankAssistantCandidates(pick.thu, stu, pick.pid) : [];
            } else {
                const kind = pick.slot === 'bible' ? 'bible' : getPartKind((md.ministryParts || [])[pick.slot] || {});
                ranked = rankStudentCandidates(pick.thu, kind, pick.pid);
            }
            const today = thursdayOfWeek(manilaTodayISO());
            return ranked.filter(c => c.p.id !== pick.pid).map(c => {
                const ds = Object.keys(cells[c.p.id] || {}).sort();
                const past = ds.filter(d => d <= today);
                return { ...c, never: !hasAny(c.p.id), noneYet: !past.length, wait: past.length ? weeksBetween(past[past.length - 1], today) : null, next: ds.find(d => d > today) || null };
            }).sort((a, b) => (!!a.conflict - !!b.conflict) || (b.never - a.never) || (b.noneYet - a.noneYet) || (b.score - a.score));
        }
        function renderStudentGridPicker(pick) {
            const md = getWeekData(pick.thu);
            const cur = getPerson(pick.pid);
            const pt = pick.slot === 'bible' ? null : (md.ministryParts || [])[pick.slot];
            const what = pick.slot === 'bible' ? '#3 Bible Reading' : `#${partNumberOf(pt && pt.title, 4 + pick.slot)} ${titleText(pt && pt.title) || 'Student part'}`;
            const list = studentGridCandidates(pick).slice(0, 14);
            return `<div class="sg-picker" id="sgPicker">
                <div class="sg-picker-h"><b>Give to someone else:</b> ${meetingDayName(pick.thu).slice(0, 3)} ${shortDate(pick.thu)} · ${escHtml(what)}${pick.role === 'assistant' ? ' (assistant)' : ''} — now <b>${escHtml(cur ? personLabel(cur) : '?')}</b>
                    <button class="stu-x" title="Close" onclick="closeStudentGridPick()">✕</button></div>
                <div class="sg-picker-list">${list.length ? list.map(c => {
                    const tag = c.never ? '<span class="sg-tag sg-tag-none">no part yet</span>' : c.noneYet ? `<span class="sg-tag sg-tag-first">first part ${shortDate(c.next)}</span>` : `<span class="sg-tag">${c.wait === 0 ? 'this week' : c.wait + ' wk' + (c.wait === 1 ? '' : 's') + ' ago'}${c.next ? ` · next ${shortDate(c.next)}` : ''}</span>`;
                    const warn = c.conflict ? `<span class="sg-warn">${escHtml(c.notes[0] || 'not available')}</span>` : (c.notes.find(n => /^⚠/.test(n)) ? `<span class="sg-warn">${escHtml(c.notes.find(n => /^⚠/.test(n)))}</span>` : '');
                    return `<button type="button" class="sg-cand${c.conflict ? ' sg-cand-off' : ''}" onclick="applyStudentGridPick('${c.p.id}')">${escHtml(personLabel(c.p))}${c.p.pioneer ? ' (RP)' : ''} ${tag}${warn}</button>`;
                }).join('') : '<span class="stu-muted">No one else can take this part.</span>'}</div>
                <div class="stu-hint">Sorted: no part yet first, then the app's usual order (partner, spacing, same week). ↩ Undo is right here after you change it.</div>
            </div>`;
        }
        function applyStudentGridPick(newId) {
            const pick = fairState.sgPick; if (!pick) return;
            const np = getPerson(newId), cur = getPerson(pick.pid);
            if (!np) return;
            const c = studentGridCandidates(pick).find(x => x.p.id === newId);
            if (c && c.conflict && !confirm(`${personLabel(np)}: ${c.notes[0] || 'not a good fit for this week'}.\n\nGive the part to them anyway?`)) return;
            pushAssignmentUndoState(true);
            if (pick.role === 'assistant') assignAssistant(pick.thu, pick.slot, newId);
            else assignStudent(pick.thu, pick.slot, newId);
            fairState.sgPick = null;
            fairState.sgUndo = { text: `${shortDate(pick.thu)}: ${cur ? personLabel(cur) : '?'} → ${personLabel(np)}` };
            renderFairnessView();
            appToast(`✅ ${fairState.sgUndo.text}${pick.role === 'assistant' ? ' (assistant)' : ''}.\nMake the new S-89 slip for this part (🧾 in the Students tab).`, 'ok', 9000);
        }
        function undoStudentGridPick() {
            if (!fairState.sgUndo) return;
            fairState.sgUndo = null;
            undoLastAssignmentChange();
            renderFairnessView();
        }

        function renderFairnessView() {
            const el = document.getElementById('fairnessContent');
            if (!el) return;
            const { today, from, to } = fairPeriod();
            const opt = (field, v, l) => `<option value="${v}" ${String(fairState[field]) === String(v) ? 'selected' : ''}>${l}</option>`;
            let h = `<div class="fair-toolbar">
                <div class="fair-tabs">
                    <button class="${fairState.view === 'students' ? 'btn-primary' : 'btn-secondary'}" onclick="setFair('view','students')">🎓 Students</button>
                    <button class="${fairState.view === 'sgrid' ? 'btn-primary' : 'btn-secondary'}" onclick="setFair('view','sgrid')">🗓 Students grid</button>
                    <button class="${fairState.view === 'brothers' ? 'btn-primary' : 'btn-secondary'}" onclick="setFair('view','brothers')">📋 Brothers' parts</button>
                </div>
                <label class="fair-field">Period <select onchange="setFair('months', this.value)">${opt('months', 3, 'Last 3 months')}${opt('months', 6, 'Last 6 months')}${opt('months', 12, 'Last 12 months')}</select></label>
                <label class="stu-check"><input type="checkbox" ${fairState.includeFuture ? 'checked' : ''} onchange="setFair('includeFuture', this.checked)"> Include scheduled (future) parts</label>
            </div>
            <p class="fair-hint">Counts run from ${plainShortDate(from)}, ${from.slice(0, 4)}${fairState.includeFuture ? ' through every scheduled week' : ` to today (${plainShortDate(today)})`}. No-meeting weeks are not counted.</p>`;
            if (fairState.view === 'sgrid' && fairState.sgUndo) h += `<div class="s38-banner">✅ Changed ${escHtml(fairState.sgUndo.text)}. <button class="btn-secondary text-sm" onclick="undoStudentGridPick()">↩ Undo</button></div>`;
            h += fairState.view === 'students' ? renderFairStudents(today, from, to) : fairState.view === 'sgrid' ? renderStudentGrid(today, from, to) : renderFairBrothers(today, from, to);
            el.innerHTML = h;
        }

        function renderFairStudents(today, from, to) {
            if (!people.length) return '<div class="stu-empty">The roster is empty. Add people in the Students tab Roster first.</div>';
            const hist = buildStudentHistory();
            const nowThu = thursdayOfWeek(today);
            const pool = people.filter(p => p.active !== false && p.gender && (p.atas !== 'Elder' || studentSettings.includeElders))
                .filter(p => fairState.gender === 'all' || p.gender === fairState.gender);
            const noGender = people.filter(p => p.active !== false && !p.gender).length;
            const rows = pool.map(p => {
                const all = hist[p.id] || [];
                const past = all.filter(e => e.date <= today);
                const lastStu = past.find(e => e.role === 'Estudyante') || null;
                const lastAny = past[0] || null;
                const next = [...all].reverse().find(e => e.date > today) || null;
                const inP = all.filter(e => e.date >= from && e.date <= to);
                const stuN = inP.filter(e => e.role === 'Estudyante').length;
                const asN = inP.filter(e => e.role === 'Assistant').length;
                const wait = lastStu ? weeksBetween(lastStu.date, nowThu) : null;
                return { p, lastStu, lastAny, next, stuN, asN, wait };
            });
            const never = rows.filter(r => !r.lastStu && !r.next).length;
            const longWait = rows.filter(r => r.lastStu && !r.next && r.wait >= FAIR_WAIT_WEEKS).length;
            const scheduled = rows.filter(r => r.next).length;
            const maxStu = Math.max(1, ...rows.map(r => r.stuN));
            const sorters = {
                waiting: (a, b) => (!!a.next - !!b.next) || ((b.wait ?? 9999) - (a.wait ?? 9999)) || personLabel(a.p).localeCompare(personLabel(b.p)),
                most: (a, b) => (b.stuN - a.stuN) || (b.asN - a.asN) || personLabel(a.p).localeCompare(personLabel(b.p)),
                name: (a, b) => personLabel(a.p).localeCompare(personLabel(b.p))
            };
            rows.sort(sorters[fairState.sort] || sorters.waiting);
            const gopt = (v, l) => `<option value="${v}" ${fairState.gender === v ? 'selected' : ''}>${l}</option>`;
            const sopt = (v, l) => `<option value="${v}" ${fairState.sort === v ? 'selected' : ''}>${l}</option>`;
            let h = `<div class="fair-cards">
                ${fairCard(pool.length, 'in the student rotation')}
                ${fairCard(never, 'never had a part (nothing scheduled)', never ? 'warn' : 'ok')}
                ${fairCard(longWait, `waiting ${FAIR_WAIT_WEEKS}+ weeks (nothing scheduled)`, longWait ? 'warn' : 'ok')}
                ${fairCard(scheduled, 'already scheduled ahead')}
            </div>`;
            if (noGender) h += `<div class="stu-warn">⚠ ${noGender} active ${noGender === 1 ? 'person has' : 'people have'} no Brother/Sister set and ${noGender === 1 ? 'is' : 'are'} left out of this list.</div>`;
            h += `<div class="fair-filters">
                <label class="fair-field">Show <select onchange="setFair('gender', this.value)">${gopt('all', 'Everyone')}${gopt('Brother', 'Brothers')}${gopt('Sister', 'Sisters')}</select></label>
                <label class="fair-field">Sort <select onchange="setFair('sort', this.value)">${sopt('waiting', 'Longest waiting first')}${sopt('most', 'Most parts first')}${sopt('name', 'Name')}</select></label>
            </div>
            <table class="stu-table fair-table"><thead><tr><th>Name</th><th>Role</th><th>Last part as Student</th><th>Waiting</th><th>As Student</th><th>As Assistant</th><th>Next scheduled</th></tr></thead><tbody>`;
            rows.forEach(r => {
                const tone = r.next ? '' : (!r.lastStu ? 'fair-never' : (r.wait >= FAIR_WAIT_WEEKS ? 'fair-long' : ''));
                const waitTxt = r.next ? '<span class="stu-muted">scheduled</span>' : (!r.lastStu ? '<b>never</b>' : `<b>${r.wait}</b> wk${r.wait === 1 ? '' : 's'}`);
                h += `<tr class="${tone}">
                    <td>${escHtml(personLabel(r.p))}${r.p.pioneer ? ' <span class="stu-badge">RP</span>' : ''} <span class="fair-g">${r.p.gender === 'Brother' ? '♂' : '♀'}</span></td>
                    <td>${escHtml(r.p.atas)}</td>
                    <td>${r.lastStu ? `${escHtml(STUDENT_KINDS[r.lastStu.kind]?.short || r.lastStu.kind)} · ${shortDate(r.lastStu.date)}` : '<span class="stu-muted">—</span>'}</td>
                    <td>${waitTxt}</td>
                    <td>${fairBar(r.stuN, maxStu)}</td>
                    <td class="fair-num">${r.asN || '<span class="stu-muted">0</span>'}</td>
                    <td>${r.next ? `${escHtml(STUDENT_KINDS[r.next.kind]?.short || r.next.kind)} (${escHtml(roleLabel(r.next.role))}) · ${shortDate(r.next.date)}` : '<span class="stu-muted">—</span>'}</td></tr>`;
            });
            return h + `</tbody></table>`;
        }

        function renderFairBrothers(today, from, to) {
            const pool = brothers.filter(b => isSelectableForAssignment(b));
            if (!pool.length) return '<div class="stu-empty">No brothers yet. Add Elders/MS in the Students tab Roster first.</div>';
            const nowThu = thursdayOfWeek(today);
            const hist = buildStudentHistory();
            const counted = assignments.filter(a => !isNoMeetingWeek(a.date));
            // v81: weekend (public talk, chairman, WT reader, prayer) — mula sa ☀️ Weekend tab
            const withWk = fairState.weekend !== false;
            const wkAll = sundayAssignments.filter(sa => !isNoMeetingWeek(thursdayOfWeek(sa.date)) || WEEKEND_ROLES[weekendRoleOf(sa)].talk);
            const rows = pool.map(b => {
                const mine = counted.filter(a => a.brotherId === b.id);
                const inP = mine.filter(a => a.date >= from && a.date <= to);
                const wkMine = wkAll.filter(sa => sa.brotherId === b.id);
                const wkIn = wkMine.filter(sa => sa.date >= from && sa.date <= to);
                const wkBy = {};
                wkIn.forEach(sa => { const r = weekendRoleOf(sa); wkBy[r] = (wkBy[r] || 0) + 1; });
                const byType = {};
                inP.forEach(a => { byType[a.type] = (byType[a.type] || 0) + 1; });
                const allDates = mine.map(a => meetingISO(a.date)).concat(withWk ? wkMine.map(sa => sa.date) : []);
                const pastDates = allDates.filter(d => d <= today).sort();
                const futureDates = allDates.filter(d => d > today).sort();
                const person = findPersonByName(b.name);
                const stuN = person ? (hist[person.id] || []).filter(e => e.date >= from && e.date <= to).length : 0;
                const last = pastDates[pastDates.length - 1] || null;
                return { b, total: inP.length + (withWk ? wkIn.length : 0), mid: inP.length, wk: wkIn.length, wkBy, byType, last, next: futureDates[0] || null, stuN, since: last ? weeksBetween(last, nowThu) : null };
            });
            const active = rows.filter(r => r.total > 0);
            const avg = active.length ? rows.reduce((s, r) => s + r.total, 0) / rows.length : 0;
            const max = Math.max(1, ...rows.map(r => r.total));
            // v15: ikumpara sa inaasahan — Light ½ ay inaasahang kalahati; ★ ay may kaunting dagdag
            const wSum = rows.reduce((s, r) => s + brotherExpectedWeight(r.b), 0) || 1;
            const unit = rows.reduce((s, r) => s + r.total, 0) / wSum;
            rows.forEach(r => {
                r.expected = unit * brotherExpectedWeight(r.b);
                r.heavy = avg > 0 && r.total > r.expected * 1.5 && r.total - r.expected >= 1.5;
                r.idle = !r.next && (r.since === null || r.since >= FAIR_WAIT_WEEKS / brotherLoad(r.b));
            });
            const sorters = {
                total: (a, b) => (b.total - a.total) || a.b.name.localeCompare(b.b.name),
                least: (a, b) => (a.total - b.total) || a.b.name.localeCompare(b.b.name),
                since: (a, b) => ((b.since ?? 9999) - (a.since ?? 9999)) || a.b.name.localeCompare(b.b.name),
                name: (a, b) => BROTHER_CATEGORIES.indexOf(getBrotherCategory(a.b)) - BROTHER_CATEGORIES.indexOf(getBrotherCategory(b.b)) || a.b.name.localeCompare(b.b.name)
            };
            rows.sort(sorters[fairState.brSort] || sorters.total);
            const heavy = rows.filter(r => r.heavy).length, idle = rows.filter(r => r.idle).length;
            const lo = rows.length ? Math.min(...rows.map(r => r.total)) : 0;
            const sopt = (v, l) => `<option value="${v}" ${fairState.brSort === v ? 'selected' : ''}>${l}</option>`;
            let h = `<div class="fair-cards">
                ${fairCard(`${lo}–${max === 1 && !rows.some(r => r.total) ? 0 : max}`, 'parts per brother (lowest–highest)')}
                ${fairCard(avg.toFixed(1), 'average per brother')}
                ${fairCard(heavy, 'carrying 1.5× their expected share 🔴', heavy ? 'warn' : 'ok')}
                ${fairCard(idle, `no part in ${FAIR_WAIT_WEEKS}+ weeks, nothing scheduled 🟡`, idle ? 'warn' : 'ok')}
            </div>
            <div class="fair-filters"><label class="stu-check"><input type="checkbox" ${withWk ? 'checked' : ''} onchange="setFair('weekend', this.checked)"> Count weekend parts (☀️ Weekend tab)</label>
                <label class="fair-field">Sort <select onchange="setFair('brSort', this.value)">${sopt('total', 'Most parts first')}${sopt('least', 'Fewest parts first')}${sopt('since', 'Longest since last part')}${sopt('name', 'Elders, then MS, then name')}</select></label></div>
            <table class="stu-table fair-table"><thead><tr><th>Brother</th><th></th><th>Parts in period${withWk ? ' (midweek + weekend)' : ''}</th><th>By assignment</th>${withWk ? '<th>Weekend</th>' : ''}<th>Student parts</th><th>Last</th><th>Next</th></tr></thead><tbody>`;
            rows.forEach(r => {
                const chips = ASSIGNMENT_TYPES.filter(t => r.byType[t]).map(t => `<span class="fair-chip">${escHtml(typeLabel(t))} ${r.byType[t]}</span>`).join('') || '<span class="stu-muted">—</span>';
                h += `<tr class="${r.heavy ? 'fair-heavy' : r.idle ? 'fair-long' : ''}">
                    <td>${escHtml(r.b.name)}${loadTags(r.b)} ${r.heavy ? '🔴' : r.idle ? '🟡' : ''}</td>
                    <td><span class="stu-badge">${escHtml(getBrotherCategory(r.b))}</span></td>
                    <td>${fairBar(r.total, max, r.heavy ? 'heavy' : '')}${withWk && r.wk ? `<div class="stu-muted" style="font-size:11px">${r.mid} midweek + ${r.wk} weekend</div>` : ''}${Math.abs(r.expected - avg) > 0.25 ? `<div class="stu-muted" style="font-size:11px">expected ≈ ${r.expected.toFixed(1)}</div>` : ''}</td>
                    <td class="fair-chips">${chips}</td>
                    ${withWk ? `<td class="fair-chips">${['talk', 'away', 'chair', 'wt', 'prayer', 'other'].filter(k => r.wkBy[k]).map(k => `<span class="fair-chip fair-chip-wk">${escHtml(WEEKEND_ROLES[k].short)} ${r.wkBy[k]}</span>`).join('') || '<span class="stu-muted">—</span>'}</td>` : ''}
                    <td class="fair-num">${r.stuN || '<span class="stu-muted">0</span>'}</td>
                    <td>${r.last ? `${shortDate(r.last)} <span class="stu-muted">(${r.since} wk${r.since === 1 ? '' : 's'})</span>` : '<span class="stu-muted">—</span>'}</td>
                    <td>${r.next ? shortDate(r.next) : '<span class="stu-muted">—</span>'}</td></tr>`;
            });
            return h + `</tbody></table>`;
        }

        // ==================== v10: "Brother" tag → CBS Reader lang ====================
        // Patakaran ng overseer: ang brother na hindi Elder o MS ay puwede lang maging CBS Reader sa Assignments tab.
        // (Hindi nito ginagalaw ang student parts sa Students tab.)
        const BROTHER_TAG_TYPES = ['CBS Reader'];
        function categoryAllowsType(brother, type) {
            return !brother || getBrotherCategory(brother) !== 'Brother' || BROTHER_TAG_TYPES.includes(type);
        }
        function checkBrotherRule(brotherId, type) {
            const b = brothers.find(x => x.id === brotherId);
            if (categoryAllowsType(b, type)) return true;
            alert(`${b.name} is tagged "Brother" (not Elder or MS), so he can only be assigned CBS Reader.\n\nIf he has been appointed, change his Role in the Students tab Roster.`);
            return false;
        }

        // ==================== v11 helpers ====================
        const PART_FAMILY = { 'Opening Prayer': 'prayer', 'Closing prayer': 'prayer', 'CBS': 'cbs', 'CBS Reader': 'cbs' };
        function partFamily(type) { return PART_FAMILY[type] || type; }
        function addDaysISO(dateStr, n) {
            const d = new Date(new Date(dateStr + 'T12:00:00+08:00').getTime() + n * 86400000);
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        }
        // Susunod/naunang Huwebes na MAY pulong (hanggang 5 linggo)
        function adjacentMeeting(dateStr, dir) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return null;
            for (let k = 1; k <= 5; k++) {
                const t = addDaysISO(dateStr, 7 * k * dir);
                if (!isNoMeetingWeek(t)) return t;
            }
            return null;
        }
        // Mga bahagi sa Students tab bawat pangalan (Bible reading, student parts, assistant, at Pagtalakay)
        function studentTabPartsByName() {
            const map = {};
            const add = (name, date, label) => {
                const k = normalizeBrotherName(name || '');
                if (!k) return;
                (map[k] = map[k] || []).push({ date, label });
            };
            Object.keys(meetingEditorData).forEach(key => {
                const m = key.match(/^week_(\d{4}-\d{2}-\d{2})$/);
                if (!m || isNoMeetingWeek(m[1])) return;
                const md = meetingEditorData[key] || {};
                add(md.bibleReadingName, m[1], 'Bible Reading');
                (md.ministryParts || []).forEach(p => {
                    const kind = getPartKind(p);
                    if (kind === 'chairman') return; // kasama na sa atas ng chairman
                    const lbl = STUDENT_KINDS[kind]?.short || 'Student part';
                    add(p.name, m[1], lbl);
                    if (STUDENT_KINDS[kind]?.assistant) add(p.assistant, m[1], `${lbl} (assistant)`);
                });
            });
            return map;
        }
        // Mga atas sa Assignments tab ng isang tao (para sa Students tab ranking)
        function gridPartsOfPerson(p) {
            const n = normalizeBrotherName(personName(p));
            const b = brothers.find(x => normalizeBrotherName(x.name) === n);
            return b ? assignments.filter(a => a.brotherId === b.id && !isNoMeetingWeek(a.date)) : [];
        }

        // ==================== v12: CBS Reader, 10-min talk, Spiritual Gems ====================
        // Patakaran ng overseer (Okt 5 2026):
        //  • CBS Reader → MS at Brothers lang (hindi elder). Auto-assign: hindi isinasama; mano-mano: magtatanong muna.
        //  • 10-min talk (Kayamanan) → elder; MS hanggang N beses bawat buwan para sa buong kongregasyon (default 2).
        //  • Spiritual Gems → mas madalas sa MS (~70–85% sa test; puwede pa rin ang elder): binibilang ang MS na parang may 1 mas kaunting atas.
        const MS_GEMS_PREFERENCE = 1;
        const SAME_TYPE_WEIGHT = 1; // parehong uri ng atas sa ±13 linggo = parang 1 dagdag na atas
        // Auto-assign: unahin ang mga atas na may pinakamakitid na pagpipilian, para hindi maubos ang MS sa panalangin
        // bago umabot sa CBS Reader (MS/Brothers lang), at ang elders bago umabot sa Chairman/CBS.
        const AUTO_FILL_ORDER = ['CBS Reader', 'OCLM Chairman', 'CBS', 'Espiritual na Hiyas', '10 mins talk', 'Pamumuhay', 'Opening Prayer', 'Closing prayer'];
        function msTalkCap() {
            const n = parseInt(meetingSettings.msTalkMax, 10);
            return isNaN(n) ? 2 : Math.max(0, n);
        }
        // v58: buwan ng pulong = buwan ng Lunes ng linggo (kapareho ng getThursdaysForMonthByWeekStart at ng auto-assign)
        function meetingMonthKey(thu) {
            const mon = new Date(new Date(thu + 'T12:00:00+08:00').getTime() - 3 * 86400000);
            return `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, '0')}`;
        }
        function msLivingTarget() { const n = parseInt(meetingSettings.msLivingMin, 10); return isNaN(n) ? 1 : Math.max(0, n); }
        function isMSBrotherId(id) { const b = brothers.find(x => x.id === id); return !!b && getBrotherCategory(b) === 'MS'; }
        function msCountInMonth(monthKey, type, exceptDate) {
            return assignments.filter(a => a.type === type && a.date !== exceptDate && /^\d{4}-\d{2}-\d{2}$/.test(a.date || '') &&
                meetingMonthKey(a.date) === monthKey && !isNoMeetingWeek(a.date) && isMSBrotherId(a.brotherId) &&
                (type !== 'Pamumuhay' || !isShortLivingSlot(a.date, pamIndexOf(a)))).length; // v59: Living = 15-min na bahagi lang
        }
        // v58: may MS na 10-min talk sa katabing pulong? (hindi magkasunod ang talk ng mga MS)
        function msTalkAdjacent(date) {
            const near = [adjacentMeeting(date, -1), adjacentMeeting(date, 1)].filter(Boolean);
            return assignments.some(a => a.type === '10 mins talk' && near.includes(a.date) && isMSBrotherId(a.brotherId));
        }
        // v61: ilang MS ang may Living-as-Christians na bahagi sa linggong ito (hindi kasama ang pinapalitang slot)
        function msLivingOnDate(date) {
            return assignments.filter(a => a.type === 'Pamumuhay' && a.date === date && isMSBrotherId(a.brotherId)).length;
        }
        function msTalkCount(date) {
            return msCountInMonth(meetingMonthKey(date), '10 mins talk', date);
        }
        function roleRuleViolation(brother, date, type) {
            if (!brother) return '';
            const cat = getBrotherCategory(brother);
            if (type === 'CBS Reader' && cat === 'Elder') return 'reader';
            if (type === '10 mins talk' && cat === 'MS' && date && msTalkCount(date) >= msTalkCap()) return 'mstalk';
            if (type === '10 mins talk' && cat === 'MS' && date && msTalkAdjacent(date)) return 'mstalkadj';
            // v61: kapag dalawa ang bahagi sa Living as Christians — isang elder at isang MS, hindi dalawang MS
            if (type === 'Pamumuhay' && cat === 'MS' && date && msLivingOnDate(date) >= 1) return 'mslivweek';
            // v59: MS sa 15-min na Living as Christians — isang beses lang bawat buwan (ang mas maiikling bahagi ay puwede)
            if (type === 'Pamumuhay' && cat === 'MS' && date && !isShortLivingSlot(date, nextPamumuhaySlot(date)) &&
                msCountInMonth(meetingMonthKey(date), 'Pamumuhay', date) >= msLivingTarget()) return 'msliving';
            return '';
        }
        function confirmRoleRule(brotherId, type, date) {
            const b = brothers.find(x => x.id === brotherId);
            const v = roleRuleViolation(b, date, type);
            if (!v) return true;
            if (v === 'reader') return confirm(`CBS Reader goes to ministerial servants and brothers. ${b.name} is an elder.\n\nAssign anyway?`);
            if (v === 'mslivweek') return confirm(`A ministerial servant already has the other Living as Christians part this week. When there are two parts, one goes to an elder and one to an MS.\n\n${b.name} is MS. Assign anyway?`);
            if (v === 'msliving') return confirm(`Ministerial servants take a 15-min Living as Christians part ${msLivingTarget()} time(s) a month — this month already has ${msCountInMonth(meetingMonthKey(date), 'Pamumuhay', date)}. Parts shorter than 15 minutes are fine.\n\n${b.name} is MS. Assign anyway?`);
            if (v === 'mstalkadj') return confirm(`A ministerial servant already gives the 10-min talk the meeting before or after. MS talks are spread out, not back-to-back.\n\n${b.name} is MS. Assign anyway?`);
            const month = new Date(date + 'T12:00:00+08:00').toLocaleDateString('en-US', { month: 'long' });
            return confirm(`Ministerial servants give the 10-min talk at most ${msTalkCap()} time(s) a month — ${month} already has ${msTalkCount(date)}.\n\n${b.name} is MS. Assign anyway?`);
        }

        // ==================== v13: Students — partners, variety, back-to-back, Fix ====================
        let studentUndoSnapshots = [];
        function studentAdjacencyContext(thursday) {
            return { prev: adjacentMeeting(thursday, -1), next: adjacentMeeting(thursday, 1), stuMap: studentTabPartsByName() };
        }
        // May bahagi ba ang tao sa pulong bago o pagkatapos? (Estudyante/Assistant, Pagtalakay, o atas sa Assignments tab)
        function adjacentPartNote(p, thursday, hist, ctx) {
            const near = d => !!d && (d === ctx.prev || d === ctx.next);
            const rel = d => d < thursday ? 'the meeting before' : 'the meeting after';
            const h = (hist[p.id] || []).find(e => near(e.date));
            if (h) return `has a part ${rel(h.date)} (${STUDENT_KINDS[h.kind]?.short || h.kind}, ${roleLabel(h.role)})`;
            const g = gridPartsOfPerson(p).find(a => near(a.date));
            if (g) return `has ${typeLabel(g.type)} ${rel(g.date)}`;
            const st = (ctx.stuMap[normalizeBrotherName(personName(p))] || []).find(x => near(x.date));
            if (st) return `has ${st.label} ${rel(st.date)}`;
            return '';
        }

        // Mga problema sa Students tab mula sa susunod na linggo (hindi ginagalaw ang kasalukuyang linggo):
        //  'pair' = magkapartner na ulit; 'consecutive' = may bahagi ang tao sa magkasunod na pulong.
        function findStudentIssues() {
            const thisThu = thursdayOfWeek(manilaTodayISO());
            const weeks = Object.keys(meetingEditorData).map(k => (k.match(/^week_(\d{4}-\d{2}-\d{2})$/) || [])[1])
                .filter(Boolean).filter(d => !isNoMeetingWeek(d)).sort();
            const issues = [], taken = new Set(), firstPair = {};
            const keyOf = (a, b) => [a, b].sort().join('|');
            const items = {}; // pid -> [{date, slot, role, clearable}]
            const addItem = (pid, date, slot, role) => { if (pid) (items[pid] = items[pid] || []).push({ date, slot, role }); };
            weeks.forEach(thu => {
                const md = meetingEditorData[getMeetingEditorKey(thu)] || {};
                addItem(md.bibleReadingId || findPersonByName(md.bibleReadingName)?.id, thu, 'bible', 'student');
                (md.ministryParts || []).forEach((part, i) => {
                    const kind = getPartKind(part);
                    if (isLeaderKind(kind)) return;
                    const sid = part.studentId || findPersonByName(part.name)?.id;
                    const aid = STUDENT_KINDS[kind]?.assistant ? (part.assistantId || findPersonByName(part.assistant)?.id) : null;
                    addItem(sid, thu, i, 'student');
                    addItem(aid, thu, i, 'assistant');
                    if (sid && aid) {
                        const k = keyOf(sid, aid);
                        if (firstPair[k] && thu > thisThu && !taken.has(`${thu}|${i}|assistant`)) {
                            issues.push({ kind: 'pair', thu, slot: i, role: 'assistant', d1: firstPair[k], names: [part.name, part.assistant] });
                            taken.add(`${thu}|${i}|assistant`);
                        }
                        if (!firstPair[k]) firstPair[k] = thu;
                    }
                });
            });
            Object.entries(items).forEach(([pid, list]) => {
                const p = getPerson(pid);
                if (!p) return;
                const grid = gridPartsOfPerson(p).map(a => ({ date: a.date, slot: null, role: 'grid', label: typeLabel(a.type) }));
                const all = list.concat(grid);
                const dates = [...new Set(all.map(x => x.date))].sort();
                dates.forEach(d1 => {
                    const d2 = adjacentMeeting(d1, 1);
                    if (!d2 || !dates.includes(d2)) return;
                    const pickAt = d => all.find(x => x.date === d && x.slot !== null && d > thisThu);
                    const c = pickAt(d2) || pickAt(d1);
                    if (!c) return; // Assignments tab lang — hawak ng 🔁 Spread them out
                    const key = `${c.date}|${c.slot}|${c.role}`;
                    if (taken.has(key) || (c.role === 'assistant' && taken.has(`${c.date}|${c.slot}|student`))) return;
                    taken.add(key);
                    issues.push({ kind: 'consecutive', thu: c.date, slot: c.slot, role: c.role, d1, d2, names: [personName(p)] });
                });
            });
            return issues.sort((a, b) => a.thu.localeCompare(b.thu));
        }
        function renderStudentIssuesBanner() {
            const listAll = findStudentIssues();
            const accepted = pruneAcceptedWarnings(listAll.map(studentIssueFp), ['st|']);
            const list = listAll.filter(x => !accepted.has(studentIssueFp(x)));
            if (!list.length) return '';
            const pairs = list.filter(x => x.kind === 'pair'), cons = list.filter(x => x.kind === 'consecutive');
            const ex = list.slice(0, 5).map(x => x.kind === 'pair'
                ? `${escHtml(x.names[0])} & ${escHtml(x.names[1])} again on ${shortDate(x.thu)} (first ${shortDate(x.d1)})`
                : `${escHtml(x.names[0])} — ${shortDate(x.d1)} & ${shortDate(x.d2)}`).join(' · ');
            return `<div class="s38-banner banner-closable"><button class="banner-x" title="Accept these — they will not show again unless you make a new one" onclick="dismissStudentIssuesBanner()">✕</button>🔁 <b>${[pairs.length ? `${pairs.length} repeated partner${pairs.length === 1 ? '' : 's'}` : '', cons.length ? `${cons.length} back-to-back part${cons.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ')}</b> from next week on.
                <div class="s38-list">${ex}${list.length > 5 ? ` · …and ${list.length - 5} more` : ''}</div>
                <button class="btn-primary text-sm" onclick="startStudentFix()">🔁 Fix these</button></div>`;
        }
        function dismissStudentIssuesBanner() {
            const accepted = getAcceptedWarnings();
            const list = findStudentIssues().filter(x => !accepted.has(studentIssueFp(x)));
            acceptWarnings(list.map(studentIssueFp));
            renderStudentsView();
        }
        function startStudentFix() {
            const accepted = getAcceptedWarnings();
            const list = findStudentIssues().filter(x => !accepted.has(studentIssueFp(x)));
            if (!list.length) { alert('No repeated partners or back-to-back student parts from next week on (accepted ones are skipped).'); return; }
            const pairs = list.filter(x => x.kind === 'pair').length, cons = list.length - pairs;
            startStudentAutoAssign({ clears: list.map(x => ({ thu: x.thu, slot: x.slot, role: x.role })),
                fixInfo: [pairs ? `${pairs} repeated partner(s)` : '', cons ? `${cons} back-to-back part(s)` : ''].filter(Boolean).join(', ') });
        }

        // ==================== v13: Auto-assign month range (Assignments + Students) ====================
        function addMonthsKey(key, n) {
            let [y, m] = key.split('-').map(Number);
            m += n;
            while (m > 12) { m -= 12; y++; }
            while (m < 1) { m += 12; y--; }
            return `${y}-${String(m).padStart(2, '0')}`;
        }
        function getAutoRange(which) {
            const now = manilaTodayISO().slice(0, 7);
            const ok = v => /^\d{4}-\d{2}$/.test(v || '');
            const from = ok(meetingSettings.autoFrom) ? meetingSettings.autoFrom : now;
            let to = ok(meetingSettings.autoTo) ? meetingSettings.autoTo : addMonthsKey(from, 2);
            if (to < from) to = from;
            const months = [];
            for (let k = from; k <= to && months.length < 12; k = addMonthsKey(k, 1)) months.push(k.split('-').map(Number));
            const fmt = k => new Date(k + '-15T12:00:00+08:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
            const last = `${months[months.length - 1][0]}-${String(months[months.length - 1][1]).padStart(2, '0')}`;
            return { from, to: last, months, label: from === last ? fmt(from) : `${fmt(from)} – ${fmt(last)}` };
        }
        function setAutoRange(field, value) {
            const r = getAutoRange();
            meetingSettings.autoFrom = r.from;
            meetingSettings.autoTo = r.to;
            if (!/^\d{4}-\d{2}$/.test(value || '')) return render();
            if (field === 'from') {
                meetingSettings.autoFrom = value;
                if (meetingSettings.autoTo < value) meetingSettings.autoTo = value;
                if (meetingSettings.autoTo > addMonthsKey(value, 11)) meetingSettings.autoTo = addMonthsKey(value, 11);
            } else {
                meetingSettings.autoTo = value < meetingSettings.autoFrom ? meetingSettings.autoFrom : value;
                if (meetingSettings.autoTo > addMonthsKey(meetingSettings.autoFrom, 11)) meetingSettings.autoTo = addMonthsKey(meetingSettings.autoFrom, 11);
            }
            saveMeetingSettings();
            render();
        }
        function renderAutoRangeControls() {
            const r = getAutoRange();
            return `<span class="auto-range" title="Auto-assign fills empty slots in these months only (up to 12). Past weeks are never filled.">
                <span class="auto-range-l">Auto-assign</span>
                <label>from <input type="month" value="${r.from}" onchange="setAutoRange('from', this.value)"></label>
                <label>to <input type="month" value="${r.to}" min="${r.from}" onchange="setAutoRange('to', this.value)"></label></span>`;
        }


        // ==================== v14: Assignments tab colors (S-140 sections) ====================
        // Gray = Kayamanan, Maroon = Pamumuhay, maputla = mga panalangin; ginto = bahagi sa Students tab.
        const GRID_TYPE_STYLE = {
            'Opening Prayer':      { code: 'OP', bg: '#E5E7EB', fg: '#374151', head: '#6B7280', trail: '#F4F5F7' },
            'OCLM Chairman':       { code: 'CH', bg: '#1F2937', fg: '#FFFFFF', head: '#1F2937', trail: '#E6E8EB' },
            '10 mins talk':        { code: '10', bg: '#575A5D', fg: '#FFFFFF', head: '#575A5D', trail: '#ECEDEE' },
            'Espiritual na Hiyas': { code: 'GM', bg: '#9CA3AF', fg: '#FFFFFF', head: '#6B7280', trail: '#F1F2F4' },
            'Pamumuhay':           { code: 'LC', bg: '#7E0024', fg: '#FFFFFF', head: '#7E0024', trail: '#F7E6EB' },
            'CBS':                 { code: 'CB', bg: '#BE123C', fg: '#FFFFFF', head: '#BE123C', trail: '#FDEBEF' },
            'CBS Reader':          { code: 'RD', bg: '#FBCFE8', fg: '#9F1239', head: '#DB2777', trail: '#FEF3F8' },
            'Closing prayer':      { code: 'CP', bg: '#E5E7EB', fg: '#374151', head: '#6B7280', trail: '#F4F5F7' }
        };
        const GRID_STU_STYLE = { bg: '#FEF3C7', fg: '#92400E' };
        function gridTypeStyle(type) { return GRID_TYPE_STYLE[type] || { code: '?', bg: '#F3F4F6', fg: '#374151', head: '#374151', trail: '#F9FAFB' }; }
        // Code ng bahagi sa Students tab para sa grid
        function studentChipCode(label) {
            const l = (label || '').toLowerCase();
            if (l.includes('bible reading')) return 'BR';
            if (l.includes('(assistant)')) return 'AS';
            if (l.includes('discussion')) return 'DS';
            return 'ST';
        }
        function gridChip(code, bg, fg, cls, title) {
            return `<span class="gchip ${cls || ''}" style="background:${bg};color:${fg}" title="${escHtml(title || '')}">${code}</span>`;
        }
        // v78: pinindot na legend → palitan ang bahaging ia-assign (kapareho ng pagpili sa dropdown)
        function pickGridType(i) {
            const t = ASSIGNMENT_TYPES[i];
            const sel = document.getElementById('gridAssignmentType');
            if (!t || !sel) return;
            if (sel.value === t) return;
            sel.value = t;
            renderGrid();
        }
        // ==================== v80: 10-min talk na katabi ng public talk ng parehong brother ====================
        function findPublicTalkConflicts() {
            const fromThu = thursdayOfWeek(manilaTodayISO());
            return assignments.filter(a => a.type === '10 mins talk' && a.date >= fromThu && !isNoMeetingWeek(a.date))
                .map(a => ({ a, b: brothers.find(x => x.id === a.brotherId), pt: publicTalkNear(a.brotherId, a.date) }))
                .filter(c => c.b && c.pt)
                .sort((x, y) => x.a.date.localeCompare(y.a.date));
        }
        function renderPublicTalkBanner() {
            const list = findPublicTalkConflicts();
            if (!list.length) return '';
            return `<div class="s38-banner">
                <div><b>🎤 ${list.length} 10-min talk${list.length === 1 ? ' is' : 's are'} next to the same brother's public talk</b></div>
                <ul class="s38-list" style="margin-left:18px;list-style:disc">${list.map(c =>
                    `<li>${escHtml(c.b.name)} — 10-min talk ${weekdayShort(meetingISO(c.a.date))} ${shortDate(c.a.date)} · ${escHtml(publicTalkText(c.pt))}</li>`).join('')}</ul>
                <button class="btn-primary text-sm" onclick="fixPublicTalkConflicts()">🔁 Give these to someone else</button>
                <span class="text-xs text-gray-600" style="margin-left:8px">Or click the cell yourself. You can undo with ↩ Undo Last.</span>
            </div>`;
        }
        function fixPublicTalkConflicts() {
            const list = findPublicTalkConflicts();
            if (!list.length) return;
            const backup = JSON.parse(JSON.stringify(assignments));
            const plan = [];
            list.forEach(c => {
                assignments = assignments.filter(x => x.id !== c.a.id);
                const sug = getSuggestionsForSlot(c.a.date, c.a.type) || [];
                const pick = sug.find(s => s.tier < 2 && s.brother.id !== c.a.brotherId) || sug.find(s => s.brother.id !== c.a.brotherId);
                if (pick) { const na = { ...c.a, id: `assignment-${Date.now()}-${Math.random()}`, brotherId: pick.brother.id }; assignments.push(na); plan.push({ c, to: pick.brother }); }
                else { assignments.push(c.a); plan.push({ c, to: null }); }
            });
            assignments = backup;
            const moves = plan.filter(p => p.to), stuck = plan.filter(p => !p.to);
            if (!moves.length) { alert('No other brother is available for these weeks. Change them by hand in the grid.'); return; }
            if (!confirm(`Give these 10-min talks to someone else?\n\n` + moves.map(p => `• ${shortDate(p.c.a.date)}: ${p.c.b.name} → ${p.to.name}`).join('\n') +
                (stuck.length ? `\n\nNo one else is free for: ${stuck.map(p => shortDate(p.c.a.date)).join(', ')} (left as is).` : ''))) return;
            pushAssignmentUndoState();
            moves.forEach(p => {
                assignments = assignments.filter(x => x.id !== p.c.a.id);
                assignments.push({ ...p.c.a, id: `assignment-${Date.now()}-${Math.random()}`, brotherId: p.to.id });
            });
            saveData();
            render();
            alert(`Changed ${moves.length} 10-min talk(s). Re-export the S-140 for those weeks if it was already shared.`);
        }

        function renderGridLegend(selectedType) {
            let h = '';
            // v78: ang walong bahagi (kapareho ng Assignment dropdown) ay pindutan — pindutin para iyon ang i-assign
            ASSIGNMENT_TYPES.forEach((t, i) => {
                const st = gridTypeStyle(t);
                const on = t === selectedType;
                h += `<button type="button" class="gl-item gl-pick${on ? ' gl-sel' : ''}" onclick="pickGridType(${i})" aria-pressed="${on}" ` +
                    `title="${on ? 'Now assigning' : 'Click to assign'} ${escHtml(typeLabel(t))}" style="--gl-tint:${st.trail}">${gridChip(st.code, st.bg, st.fg)}${escHtml(typeLabel(t))}</button>`;
            });
            h += `<span class="gl-break"></span>`;
            [['BR', 'Bible Reading'], ['ST', 'Student part'], ['AS', 'Assistant'], ['DS', 'Discussion']].forEach(([c, l]) => {
                h += `<span class="gl-item">${gridChip(c, GRID_STU_STYLE.bg, GRID_STU_STYLE.fg, 'gchip-stu')}${l} <span class="gl-dim">(Students tab)</span></span>`;
            });
            const sel = gridTypeStyle(selectedType);
            h += `<span class="gl-item"><span class="gl-box" style="background:${sel.trail}"></span>Trail for ${escHtml(typeLabel(selectedType))} (→ last time)</span>`;
            h += `<span class="gl-item">${gridChip('&nbsp;&nbsp;', '#fff', '#111', 'gchip-b2b')}Also has a part the meeting before/after</span>`;
            h += `<span class="gl-item">${gridChip('&nbsp;&nbsp;', '#fff', '#111', 'gchip-month')}Same part as his previous/next one (≤ ${REPEAT_GAP_WEEKS} wks)</span>`;
            h += `<span class="gl-item"><span class="gl-box gl-now"></span>This week</span>`;
            h += `<span class="gl-item"><span class="gl-box">☀️</span>Weekend assignment</span>`;
            h += `<span class="gl-item"><span class="gl-box">🎤</span>Public talk the Saturday before/after (10-min talk)</span>`;
            return h;
        }


        // ==================== v15: Load (½, ⅓) + ★ Preferred parts + shuffle (Assignments tab) ====================
        // Load: ½ = mga kalahati ng bahagi ng iba (hal. may ibang mabigat na atas gaya ng Watchtower conductor).
        // ★ ×2 / ×3: mas madalas sa uring iyon (hal. ang OCLM overseer bilang Chairman, S-38 ¶25).
        // Sa Assignments tab lang ito; hindi apektado ang Students tab.
        const LOAD_OPTIONS = [[1, 'Normal'], [0.5, 'Light ½'], [1 / 3, 'Very light ⅓']];
        const PREF_RANK_BONUS = 3;
        let gridShuffleKey = null;
        function brotherLoad(b) {
            const v = Number(b && b.load);
            return v > 0 && v < 1 ? v : 1;
        }
        function loadLabel(v) { return v >= 0.99 ? '1×' : v >= 0.45 ? '½' : '⅓'; }
        function brotherPref(b, type) {
            const v = Number(b && b.prefer && b.prefer[type]);
            return v >= 2 ? Math.min(3, Math.round(v)) : 1;
        }
        function setBrotherLoad(id, value) {
            const b = brothers.find(x => x.id === id);
            if (!b) return;
            const v = Number(value);
            if (v > 0 && v < 1) b.load = v; else delete b.load;
            saveData(); render(); renderAssignmentSelectionModal();
        }
        function setBrotherLoadReason(id, value) {
            const b = brothers.find(x => x.id === id);
            if (!b) return;
            const v = (value || '').trim().slice(0, 60);
            if (v) b.loadReason = v; else delete b.loadReason;
            saveData(); render();
        }
        function setBrotherPref(id, type, value) {
            const b = brothers.find(x => x.id === id);
            if (!b || !ASSIGNMENT_TYPES.includes(type)) return;
            const v = Number(value);
            b.prefer = b.prefer || {};
            if (v >= 2) b.prefer[type] = Math.min(3, Math.round(v)); else delete b.prefer[type];
            if (!Object.keys(b.prefer).length) delete b.prefer;
            saveData(); render(); renderAssignmentSelectionModal();
        }
        const PREF_SHORT = { 'Opening Prayer': 'OP', 'OCLM Chairman': 'CH', '10 mins talk': '10', 'Espiritual na Hiyas': 'GM', 'Pamumuhay': 'LC', 'CBS': 'CB', 'CBS Reader': 'RD', 'Closing prayer': 'CP' };
        function loadTags(b) {
            if (!b) return '';
            let h = '';
            const l = brotherLoad(b);
            if (l < 1) h += `<span class="load-tag" title="Light load${b.loadReason ? ': ' + escHtml(b.loadReason) : ''} — gets about ${loadLabel(l)} as many Assignments-tab parts">${loadLabel(l)}</span>`;
            Object.entries(b.prefer || {}).forEach(([t, v]) => {
                if (v >= 2) h += `<span class="pref-tag" title="★ Preferred for ${escHtml(typeLabel(t))} — about ${v}× as often">★${PREF_SHORT[t] || ''}${v > 2 ? '×' + v : ''}</span>`;
            });
            return h;
        }
        function renderLoadControls(b) {
            const l = brotherLoad(b);
            return `<div class="load-row"><label>Load
                <select onchange="setBrotherLoad('${b.id}', this.value)">${LOAD_OPTIONS.map(([v, lbl]) => `<option value="${v}" ${Math.abs(l - v) < 0.01 ? 'selected' : ''}>${lbl}</option>`).join('')}</select></label>
                ${l < 1 ? `<input type="text" class="load-reason" placeholder="Reason (e.g. Watchtower conductor)" value="${escHtml(b.loadReason || '')}" onchange="setBrotherLoadReason('${b.id}', this.value)">` : '<span class="load-hint">Light = fewer Assignments-tab parts. ★ in ⚙️ Eligibility = a part he gets more often.</span>'}
            </div>`;
        }
        // Inaasahang bahagi (para sa 📊 Fairness): load × (1 + dagdag para sa ★)
        function brotherExpectedWeight(b) {
            let w = 1;
            Object.values(b.prefer || {}).forEach(v => { if (v >= 2) w += (v - 1) / Math.max(1, ASSIGNMENT_TYPES.length - 1); });
            return brotherLoad(b) * w;
        }


        // ==================== v16→v18: same part again as his previous/next part (≤ 8 weeks) ====================
        const MONTH_REPEAT_WEIGHT = 3;
        const REPEAT_GAP_WEEKS = 8; // v18: babala lang kung pareho ang kasunod na bahagi sa loob ng 8 linggo
        // "Parehong bahagi" = parehong pamilya (Opening/Closing Prayer = panalangin; CBS Conductor/Reader = CBS).
        // Hindi binibilang ang ★ preferred part ng brother (hal. Chairman ng overseer).
        function monthKeyShift(dateStr, n) { return addMonthsKey(dateStr.slice(0, 7), n); }
function monthRepeatOf(brotherId, date, type) {
            // v18: ang KASUNOD na bahagi ng brother (bago o pagkatapos ng petsang ito) — hindi buwan sa kalendaryo.
            // Babala lang kung pareho ang bahagi (parehong pamilya) at ≤ REPEAT_GAP_WEEKS ang pagitan.
            // Kapag may ibang bahagi sa pagitan (hal. Gems → Prayer → Gems), walang babala.
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return null;
            const b = brothers.find(x => x.id === brotherId);
            if (!b || brotherPref(b, type) > 1) return null;
            const fam = partFamily(type);
            const mine = assignments.filter(a => a.brotherId === brotherId && a.date !== date && !isNoMeetingWeek(a.date) && /^\d{4}-\d{2}-\d{2}$/.test(a.date));
            const before = mine.filter(a => a.date < date).sort((x, y) => y.date.localeCompare(x.date));
            const after = mine.filter(a => a.date > date).sort((x, y) => x.date.localeCompare(y.date));
            const near = [];
            if (before.length) { const d0 = before[0].date; before.filter(a => a.date === d0).forEach(a => near.push(a)); }
            if (after.length) { const d0 = after[0].date; after.filter(a => a.date === d0).forEach(a => near.push(a)); }
            const hits = near.filter(a => partFamily(a.type) === fam && weeksBetween(a.date, date) <= REPEAT_GAP_WEEKS);
            if (!hits.length) return null;
            hits.sort((x, y) => weeksBetween(x.date, date) - weeksBetween(y.date, date));
            return hits[0];
        }
        // Mga pares: {brother, first (buwan M), second (buwan M+1)} — kapag ang mas huli ay mula sa susunod na linggo pataas
function findMonthRepeats() {
            // v18: mga pares na magkasunod sa SARILING listahan ng bahagi ng brother, parehong bahagi, ≤ REPEAT_GAP_WEEKS.
            // Ang nasa magkasunod na pulong ay hawak na ng "consecutive meetings" kaya hindi na inuulit dito.
            const thisThu = thursdayOfWeek(manilaTodayISO());
            const out = [];
            brothers.forEach(b => {
                const mine = assignments.filter(a => a.brotherId === b.id && !isNoMeetingWeek(a.date) && /^\d{4}-\d{2}-\d{2}$/.test(a.date))
                    .sort((x, y) => x.date.localeCompare(y.date));
                const dates = [...new Set(mine.map(a => a.date))];
                for (let i = 1; i < dates.length; i++) {
                    const d1 = dates[i - 1], d2 = dates[i];
                    if (d2 <= thisThu || weeksBetween(d1, d2) > REPEAT_GAP_WEEKS || adjacentMeeting(d1, 1) === d2) continue;
                    const A = mine.filter(a => a.date === d1), B = mine.filter(a => a.date === d2);
                    B.forEach(a2 => {
                        if (brotherPref(b, a2.type) > 1) return;
                        const a1 = A.find(x => partFamily(x.type) === partFamily(a2.type));
                        if (a1) out.push({ brother: b, first: a1, second: a2 });
                    });
                }
            });
            return out.sort((x, y) => x.second.date.localeCompare(y.second.date));
        }


        // ==================== v17: close the Spread-them-out banner ====================
        function spacingSignature(list, months) {
            list = list || findSpacingIssues();
            months = months || findMonthRepeats();
            return list.map(c => `${c.brother.id}|${c.d1}|${c.d2}|${c.kind}`)
                .concat(months.map(m => `m|${m.brother.id}|${m.first.id}|${m.second.id}`)).sort().join(';');
        }
        function dismissSpacingBanner() {
            // v45: tanggapin ang eksaktong mga babalang kasalukuyang nakikita (hindi buong set)
            const accepted = getAcceptedWarnings();
            const list = findSpacingIssues().filter(c => !accepted.has(spacingFp(c)));
            const months = findMonthRepeats().filter(m => !accepted.has(monthRepeatFp(m)));
            acceptWarnings(list.map(spacingFp).concat(months.map(monthRepeatFp)));
            renderGrid();
        }




        // ==================== v22: Roster editing (RP, Role, name, notes) ====================
        let editingPersonId = null;
        function setPersonPioneer(id, checked) {
            const p = getPerson(id); if (!p) return;
            p.pioneer = !!checked;
            saveData();
            renderStudentsView();
        }
        function setPersonAtas(id, value) {
            const p = getPerson(id); if (!p || !PERSON_ATAS.includes(value)) return;
            p.atas = value;
            if ((value === 'Elder' || value === 'MS') && !p.gender) p.gender = 'Brother';
            syncBrothersFromPeople();
            refreshBrotherCategories();
            saveData();
            render();
        }
        function startPersonEdit(id) { editingPersonId = id; renderStudentsView(); }
        function cancelPersonEdit() { editingPersonId = null; renderStudentsView(); }
        function renderPersonEditRow(p) {
            return `<tr class="stu-editing"><td colspan="9"><div class="stu-edit">
                <label>First name <input id="editPersonFirst" value="${escHtml(p.first)}"></label>
                <label>Last name <input id="editPersonLast" value="${escHtml(p.last)}"></label>
                <label>Notes <input id="editPersonNotes" value="${escHtml(p.notes || '')}" placeholder="e.g. Commuter, Infirmed"></label>
                <button class="btn-primary text-sm" onclick="savePersonEdit('${p.id}')">💾 Save</button>
                <button class="btn-secondary text-sm" onclick="cancelPersonEdit()">Cancel</button>
                <div class="stu-note">Role, RP, Brother/Sister and Active can be changed directly in the row. A new name also updates this person's names in the schedule${p.atas === 'Elder' || p.atas === 'MS' ? ' and in the Assignments grid' : ''}.</div>
            </div></td></tr>`;
        }
        function savePersonEdit(id) {
            const p = getPerson(id); if (!p) return;
            const first = (document.getElementById('editPersonFirst')?.value || '').trim();
            const last = (document.getElementById('editPersonLast')?.value || '').trim();
            const notes = (document.getElementById('editPersonNotes')?.value || '').trim();
            if (!first || !last) { alert('Enter both the first name and the last name.'); return; }
            if (people.some(x => x.id !== id && normName(x.first) === normName(first) && normName(x.last) === normName(last))) { alert('Another person in the roster already has this name.'); return; }
            const oldName = personName(p);
            const renamed = normName(first) !== normName(p.first) || normName(last) !== normName(p.last);
            p.notes = notes;
            let parts = 0, grid = '';
            if (renamed) ({ parts, grid } = applyPersonRename(p, first, last));
            editingPersonId = null;
            syncBrothersFromPeople();
            saveData();
            render();
            if (renamed) alert(`Renamed ${oldName} → ${personName(p)}.` +
                (parts ? `\n${parts} schedule name(s) updated.` : '') + (grid ? `\nAssignments grid updated too.` : '') +
                `\nRe-export the S-140 / S-89 if this name was already printed.`);
        }
        // v23: pinagsamang pagpapalit ng pangalan (Roster ✏️ at Manage Selection ✏️)
        function applyPersonRename(p, first, last) {
            const id = p.id;
            const oldName = personName(p);
            p.first = first; p.last = last;
            let parts = 0, grid = '';
            {
                const newName = personName(p);
                // pangalan sa Students tab / S-140 (naka-link sa id; o sa lumang pangalan kung walang id)
                const same = (pid, nm) => pid === id || (!pid && normName(nm) === normName(oldName));
                Object.values(meetingEditorData).forEach(md => {
                    if (!md || typeof md !== 'object') return;
                    if (same(md.bibleReadingId, md.bibleReadingName) && (md.bibleReadingName || md.bibleReadingId)) { md.bibleReadingName = newName; md.bibleReadingId = id; parts++; }
                    (md.ministryParts || []).forEach(pt => {
                        if (same(pt.studentId, pt.name) && (pt.name || pt.studentId)) { pt.name = newName; pt.studentId = id; parts++; }
                        if (same(pt.assistantId, pt.assistant) && (pt.assistant || pt.assistantId)) { pt.assistant = newName; pt.assistantId = id; parts++; }
                    });
                });
                // Assignments grid: palitan din ang pangalan ng kaparehong brother para manatiling naka-link
                const b = brothers.find(x => normalizeBrotherName(x.name) === normalizeBrotherName(oldName));
                if (b && !brothers.some(x => x !== b && normalizeBrotherName(x.name) === normalizeBrotherName(newName))) { b.name = newName; grid = newName; }
                saveMeetingEditorData();
            }
            return { parts, grid };
        }


        // ==================== v23: rename a brother in 🎯 Manage Selection ====================
        let editingBrotherId = null;
        function findRosterPersonForBrother(b) {
            const n = normalizeBrotherName(b && b.name);
            return n ? people.find(p => normalizeBrotherName(personName(p)) === n) || null : null;
        }
        function startBrotherRename(id) { editingBrotherId = id; renderAssignmentSelectionModal(); setTimeout(() => { const el = document.getElementById('editBrotherName'); if (el && el.focus) { el.focus(); el.select && el.select(); } }, 0); }
        function cancelBrotherRename() { editingBrotherId = null; renderAssignmentSelectionModal(); }
        function saveBrotherRename(id) {
            const b = brothers.find(x => x.id === id); if (!b) return;
            const newName = (document.getElementById('editBrotherName')?.value || '').trim().replace(/\s+/g, ' ');
            if (!newName) { alert('Enter a name.'); return; }
            if (normalizeBrotherName(newName) === normalizeBrotherName(b.name)) { cancelBrotherRename(); return; }
            if (brothers.some(x => x.id !== id && normalizeBrotherName(x.name) === normalizeBrotherName(newName))) { alert('Another brother in the Assignments grid already has this name.'); return; }
            const oldName = b.name;
            const linked = findRosterPersonForBrother(b);
            const target = people.find(p => normalizeBrotherName(personName(p)) === normalizeBrotherName(newName));
            let msg;
            if (linked) {
                // naka-link sa Roster: palitan din doon para hindi madoble sa susunod na sync
                const words = newName.split(' ');
                const keepLast = normalizeBrotherName(newName).endsWith(' ' + normalizeBrotherName(linked.last));
                const last = keepLast ? newName.slice(newName.length - linked.last.length) : words[words.length - 1];
                const first = newName.slice(0, newName.length - last.length).trim();
                if (!first) { alert('Enter both a first name and a last name.'); return; }
                if (target && target.id !== linked.id) { alert(`"${newName}" is already someone else in the Roster.`); return; }
                if (!confirm(`Rename ${oldName} → ${newName}?\n\nHe is also in the Students-tab Roster, so it changes there too:\nFirst name: ${first}\nLast name: ${last}\n\nHis assignments stay.`)) return;
                const r = applyPersonRename(linked, first, last);
                if (!r.grid) b.name = newName;
                msg = `Renamed ${oldName} → ${newName} in the Assignments grid and the Roster.` + (r.parts ? `\n${r.parts} schedule name(s) updated.` : '') +
                    '';
            } else {
                b.name = newName;
                msg = `Renamed ${oldName} → ${newName}. His assignments stay.` +
                    (target ? `\n\n✓ Now matches ${personLabel(target)} in the Roster — his Students-tab parts are counted for spacing and fairness.`
                            : `\n\n⚠ Still no one in the Roster with this name.`);
            }
            editingBrotherId = null;
            syncBrothersFromPeople();
            refreshBrotherCategories();
            saveData();
            render();
            renderAssignmentSelectionModal();
            alert(msg + `\nRe-export the S-140 if this name was already printed.`);
        }


        // ==================== v27: S-140 PDF (same layout as the Word S-140) ====================
        // Ginagawa muna ang parehong Word XML (iisang pinagmumulan ng layout), saka ito iginuguhit bilang PDF.
        // Mga font: Carlito (kapareho ng sukat ng Calibri) at Caladea Bold (kapareho ng Cambria) — naka-vendor sa lib/.
        const S140_PDF = { pageW: 612, pageH: 792, top: 21.6, marginL: 36, bodyBottom: 743.78, cellPad: 5.4, footerBase: 38.69 };
        const S140_PDF_LIBS = ['lib/fontkit.umd.min.js', 'lib/s140-fonts.js'];
        function loadScriptOnce(src) {
            return new Promise((resolve, reject) => {
                const s = document.createElement('script');
                s.src = src;
                s.onload = () => resolve();
                s.onerror = () => reject(new Error('Could not load ' + src + '. Please refresh the page.'));
                document.head.appendChild(s);
            });
        }
        async function ensureS140PdfLibs() {
            if (typeof PDFLib === 'undefined') throw new Error('The PDF library (lib/pdf-lib.min.js) did not load. Please refresh the page.');
            if (typeof fontkit === 'undefined') await loadScriptOnce(S140_PDF_LIBS[0]);
            if (typeof S140_FONT_REG === 'undefined') await loadScriptOnce(S140_PDF_LIBS[1]);
        }
        function s140XmlUnesc(s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'); }
        // Maliit na parser para sa XML na ginawa mismo ng app (wTable/wRow/wCell/wPara/wRun/wSpacer/wPageBreak)
        function s140ParseBody(xml) {
            const attr = (a, n) => { const m = a.match(new RegExp('w:' + n + '="([^"]*)"')); return m ? m[1] : null; };
            const body = [];
            let tbl = null, tr = null, tc = null, p = null, r = null;
            let inPPr = false, inTcBorders = false, inTblBorders = false, inTcPr = false, inT = false;
            const re = /<(\/?)w:(\w+)([^>]*?)(\/?)>|([^<]+)/g;
            let m;
            while ((m = re.exec(xml))) {
                if (m[5] !== undefined) { if (inT && r) r.text += s140XmlUnesc(m[5]); continue; }
                const close = m[1] === '/', tag = m[2], a = m[3] || '', self = m[4] === '/';
                if (close) {
                    if (tag === 'tbl') { body.push(tbl); tbl = null; }
                    else if (tag === 'tr') { tbl.rows.push(tr); tr = null; }
                    else if (tag === 'tc') { tr.cells.push(tc); tc = null; }
                    else if (tag === 'p') { (tc ? tc.paras : body).push(p); p = null; }
                    else if (tag === 'r') { if (p && r) p.runs.push(r); r = null; }
                    else if (tag === 'pPr') inPPr = false;
                    else if (tag === 't') inT = false;
                    else if (tag === 'tcBorders') inTcBorders = false;
                    else if (tag === 'tblBorders') inTblBorders = false;
                    else if (tag === 'tcPr') inTcPr = false;
                    continue;
                }
                switch (tag) {
                    case 'tbl': tbl = { kind: 'tbl', grid: [], rows: [] }; break;
                    case 'tblBorders': inTblBorders = !self; break;
                    case 'gridCol': if (tbl) tbl.grid.push(+attr(a, 'w')); break;
                    case 'tr': tr = { minH: 0, cells: [] }; break;
                    case 'trHeight': if (tr) tr.minH = +attr(a, 'val'); break;
                    case 'tc': tc = { span: 1, fill: null, bottom: null, valign: 'top', paras: [] }; break;
                    case 'tcPr': inTcPr = !self; break;
                    case 'gridSpan': if (tc) tc.span = +attr(a, 'val'); break;
                    case 'tcBorders': inTcBorders = !self; break;
                    case 'bottom': {
                        const v = attr(a, 'val');
                        if (v && v !== 'nil' && inTcBorders && tc) tc.bottom = { val: v, sz: +(attr(a, 'sz') || 4), color: attr(a, 'color') || '000000' };
                        break;
                    }
                    case 'shd': if (tc && inTcPr) tc.fill = attr(a, 'fill'); break;
                    case 'vAlign': if (tc) tc.valign = attr(a, 'val') || 'top'; break;
                    case 'p': p = { kind: 'p', runs: [], before: 0, after: tc ? 0 : 200, line: tc ? 240 : 276, jc: 'left', markSz: 22, pageBreak: false }; break;
                    case 'pPr': inPPr = !self; break;
                    case 'spacing': if (p) {
                        const bf = attr(a, 'before'), af = attr(a, 'after'), ln = attr(a, 'line');
                        if (bf !== null) p.before = +bf; if (af !== null) p.after = +af; if (ln !== null) p.line = +ln;
                    } break;
                    case 'jc': if (p) p.jc = attr(a, 'val') || 'left'; break;
                    case 'sz': { const v = +attr(a, 'val'); if (r) r.sz = v; else if (p && inPPr) p.markSz = v; break; }
                    case 'b': if (r) r.b = true; break;
                    case 'color': if (r) r.color = attr(a, 'val'); break;
                    case 'rFonts': if (r && /major/.test(a)) r.major = true; break;
                    case 'r': r = { text: '', sz: 22, b: false, color: null, major: false }; break;
                    case 't': inT = !self; break;
                    case 'br': if (p && attr(a, 'type') === 'page') p.pageBreak = true; break;
                }
            }
            return body;
        }
        function s140Rgb(hex) {
            const n = parseInt(hex || '000000', 16);
            return PDFLib.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
        }
        // Hatiin ang talata sa mga linya ayon sa lapad (pt)
        function s140LayoutPara(F, p, widthPt) {
            const toks = [];
            p.runs.forEach(r => {
                const size = r.sz / 2, font = r.major ? F.title : (r.b ? F.bold : F.reg);
                const lh = size * (r.major ? 1.15 : 1.222), asc = size * (r.major ? 0.90 : 0.953);
                r.text.split(/(\s+)/).forEach(w => {
                    if (!w) return;
                    const ws = /^\s+$/.test(w);
                    const width = ws ? [...w].reduce((s, ch) => s + (ch === '\u2002' ? size * 0.5 : font.widthOfTextAtSize(' ', size)), 0)
                        : font.widthOfTextAtSize(w, size);
                    toks.push({ w, ws, width, size, font, color: r.color, lh, asc });
                });
            });
            // v29: maayos na paghahati ng mahabang linya —
            // (a) laging magkasama ang "(10 min.)" at ang salitang nauuna rito (hal. "Nangyari (10 min.)"), kaya hindi "min.)" lang ang maiiwan;
            // (b) kapag 2+ linya, pantay-pantay ang haba ng mga linya (parehong bilang ng linya, kaya hindi nagbabago ang taas/espasyo).
            const nextWord = i => { for (let k = i + 1; k < toks.length; k++) if (!toks[k].ws) return toks[k].w; return ''; };
            toks.forEach((t, i) => { if (t.ws) { const nw = nextWord(i); t.glue = /^\(\d+$/.test(nw) || /^min\.\)$/.test(nw); } });
            const units = [];
            let u = null, gap = [];
            toks.forEach(t => {
                if (t.ws && !t.glue) { if (u) { units.push(u); u = null; } gap.push(t); return; }
                if (!u) { u = { toks: [], width: 0, gap }; gap = []; }
                u.toks.push(t); u.width += t.width;
            });
            if (u) units.push(u);
            const wrap = W => {
                const out = [];
                let cur = null;
                units.forEach(un => {
                    const gw = un.gap.reduce((s, g) => s + g.width, 0);
                    if (cur && cur.width + gw + un.width > W + 0.01) { out.push(cur); cur = null; }
                    if (!cur) cur = { toks: [...un.toks], width: un.width };
                    else { cur.toks.push(...un.gap, ...un.toks); cur.width += gw + un.width; }
                });
                if (cur) out.push(cur);
                return out;
            };
            let lines = wrap(widthPt);
            if (lines.length > 1) {
                const k = lines.length;
                let lo = Math.max(0, ...units.map(x => x.width)), hi = widthPt;
                for (let it = 0; it < 24 && hi - lo > 0.25; it++) {
                    const mid = (lo + hi) / 2;
                    if (wrap(mid).length <= k) hi = mid; else lo = mid;
                }
                const bal = wrap(hi);
                if (bal.length === k) lines = bal;
            }
            if (!lines.length) lines = [{ toks: [], width: 0 }];
            const mark = p.markSz / 2, factor = (p.line || 240) / 240;
            lines.forEach(l => {
                l.h = (l.toks.length ? Math.max(...l.toks.map(t => t.lh)) : mark * 1.222) * factor;
                l.asc = l.toks.length ? Math.max(...l.toks.map(t => t.asc)) : mark * 0.953;
            });
            return { lines, h: p.before / 20 + lines.reduce((s, l) => s + l.h, 0) + p.after / 20 };
        }
        function s140DrawPara(page, lay, p, x, w, top) {
            let y = top + p.before / 20;
            lay.lines.forEach(l => {
                let cx = p.jc === 'right' ? x + w - S140_PDF.cellPad - l.width : p.jc === 'center' ? x + (w - l.width) / 2 : x + S140_PDF.cellPad;
                const base = S140_PDF.pageH - (y + l.asc);
                // pagsamahin ang magkakasunod na salita (kasama ang espasyo) para tama ang copy/search ng teksto sa PDF
                let seg = null;
                const flush = () => {
                    if (seg && seg.text.trim()) page.drawText(seg.text, { x: seg.x, y: base, size: seg.size, font: seg.font, color: s140Rgb(seg.color || '000000') });
                    seg = null;
                };
                l.toks.forEach(t => {
                    const special = t.ws && /[^ ]/.test(t.w); // hal. en space — hindi iginuguhit, lapad lang
                    if (special) { flush(); cx += t.width; return; }
                    if (seg && (seg.font !== t.font || seg.size !== t.size || seg.color !== t.color)) flush();
                    if (!seg) { if (t.ws) { cx += t.width; return; } seg = { text: '', x: cx, size: t.size, font: t.font, color: t.color }; }
                    seg.text += t.w; cx += t.width;
                });
                flush();
                y += l.h;
            });
        }
        // Ilatag (at iguhit kung may doc) ang buong body. Ibinabalik ang taas ng bawat pahina.
        function s140RenderBody(F, body, doc) {
            const P = S140_PDF, used = [];
            let page = null, y = 0;
            const newPage = () => {
                if (page !== null || used.length) used.push(y - P.top);
                page = doc ? doc.addPage([P.pageW, P.pageH]) : false;
                if (doc) page.drawText('S-140-TG  11/23', { x: P.marginL, y: P.footerBase, size: 10, font: F.reg, color: s140Rgb('000000') });
                y = P.top;
            };
            newPage();
            const tableLeft = P.marginL - P.cellPad;
            body.forEach(el => {
                if (el.kind === 'p') {
                    if (el.pageBreak) { newPage(); return; }
                    y += s140LayoutPara(F, el, 540).h;
                    return;
                }
                const colX = [tableLeft]; el.grid.forEach(g => colX.push(colX[colX.length - 1] + g / 20));
                el.rows.forEach(row => {
                    let col = 0;
                    const cells = row.cells.map(c => {
                        const x = colX[col], w = colX[col + c.span] - colX[col]; col += c.span;
                        const lays = c.paras.map(p => s140LayoutPara(F, p, w - 2 * P.cellPad));
                        const borderW = c.bottom ? (c.bottom.val === 'thinThickSmallGap' ? 3.0 : c.bottom.sz / 8) : 0;
                        return { c, x, w, lays, h: lays.reduce((s, l) => s + l.h, 0), borderW };
                    });
                    const borderW = Math.max(0, ...cells.map(k => k.borderW));
                    const rowH = Math.max(row.minH / 20, ...cells.map(k => k.h)) + borderW;
                    if (y + rowH > P.bodyBottom + 0.01 && y > P.top + 1) newPage();
                    if (doc) cells.forEach(k => {
                        const bottomY = P.pageH - (y + rowH);
                        if (k.c.fill) page.drawRectangle({ x: k.x, y: bottomY + borderW, width: k.w, height: rowH - borderW, color: s140Rgb(k.c.fill) });
                        const inner = rowH - borderW;
                        let top = y + (k.c.valign === 'center' ? (inner - k.h) / 2 : k.c.valign === 'bottom' ? inner - k.h : 0);
                        k.c.paras.forEach((p, i) => { s140DrawPara(page, k.lays[i], p, k.x, k.w, top); top += k.lays[i].h; });
                        if (k.c.bottom) {
                            const col = s140Rgb(k.c.bottom.color);
                            if (k.c.bottom.val === 'thinThickSmallGap') {
                                page.drawRectangle({ x: k.x, y: bottomY + 2.25, width: k.w, height: 0.6, color: col });
                                page.drawRectangle({ x: k.x, y: bottomY, width: k.w, height: 1.5, color: col });
                            } else if (k.c.bottom.val === 'dashed' || k.c.bottom.val === 'dotted') {
                                // v34: tuldok-tuldok / putol-putol na linya — gumuhit ng maikling mga segment
                                const h = Math.max(0.6, k.c.bottom.sz / 8);
                                const dash = k.c.bottom.val === 'dotted' ? h * 1.5 : 5.4, gap = k.c.bottom.val === 'dotted' ? h * 1.6 : 3.2;
                                for (let dx = 0; dx < k.w - 0.1; dx += dash + gap) {
                                    page.drawRectangle({ x: k.x + dx, y: bottomY, width: Math.min(dash, k.w - dx), height: h, color: col });
                                }
                            } else page.drawRectangle({ x: k.x, y: bottomY, width: k.w, height: Math.max(0.5, k.c.bottom.sz / 8), color: col });
                        }
                    });
                    y += rowH;
                });
            });
            used.push(y - P.top);
            return used;
        }
        // (buong font ang naka-embed — mas sigurado ang tamang pagpapakita sa lahat ng PDF viewer; ~650 KB bawat PDF)
        async function s140PdfFonts(doc) {
            doc.registerFontkit(fontkit);
            return {
                reg: await doc.embedFont(S140_FONT_REG, { subset: false, features: { liga: false, clig: false, dlig: false, calt: false } }),
                bold: await doc.embedFont(S140_FONT_BOLD, { subset: false, features: { liga: false, clig: false, dlig: false, calt: false } }),
                title: await doc.embedFont(S140_FONT_TITLE, { subset: false, features: { liga: false, clig: false, dlig: false, calt: false } })
            };
        }
        async function buildS140Pdf(year, month) {
            await ensureS140PdfLibs();
            const thursdays = getThursdaysForMonthByWeekStart(year, month);
            const doc = await PDFLib.PDFDocument.create();
            const F = await s140PdfFonts(doc);
            const avail = S140_PDF.bodyBottom - S140_PDF.top;
            // Parehong luwag ng Word; kung hindi kasya sa aktuwal na sukat ng font, unti-unting liliitan
            let xml = buildS140BodyXml(thursdays), body = s140ParseBody(xml);
            const fitsPages = b => { const u = s140RenderBody(F, b, null); return u.length === Math.ceil(thursdays.length / 2) && u.every(h => h <= avail); };
            if (!fitsPages(body)) {
                const firstRow = (xml.match(/w:trHeight w:val="(\d+)"/) || [])[1];
                for (let k = 20; k >= 0; k--) {
                    const sp = s140Lerp(k / 20);
                    if (firstRow && sp.row >= +firstRow) continue;
                    const b2 = s140ParseBody(buildS140BodyXml(thursdays, sp));
                    body = b2;
                    if (fitsPages(b2)) break;
                }
            }
            s140RenderBody(F, body, doc);
            const mName = TG_MONTHS[month];
            doc.setTitle(`S-140 ${mName} ${year} — Iskedyul ng Pulong sa Gitnang Sanlinggo`);
            doc.setCreator('Assignment Tracker');
            return await doc.save();
        }


        // ==================== v72: AUTO-SYNC SA GITHUB (data lang) ====================
        // Iisang file (data.json) sa isang PRIVATE na GitHub repo. Pagbukas / pagbalik sa tab / bawat 90s: kinukuha ang
        // pinakabago. ~5s pagkatapos ng bawat pagbabago: ina-upload. Kung may binago sa DALAWANG device bago mag-sync,
        // magtatanong kung alin ang itatago; ang hindi pinili ay sine-save sa conflicts/ sa repo (walang nawawala).
        // Ang token at mga setting ng sync ay nasa device lang (hindi isini-sync, hindi kasama sa backup).
        const SYNC_KEYS = ['nc_brothers', 'nc_assignments', 'nc_sundayAssignments', 'nc_brotherEligibility', 'nc_people',
            'nc_meetingEditorData', 'nc_meetingSettings', 'nc_studentSettings', 'nc_nameAliases', 'nc_acceptedWarnings', 'nc_wbDetails'];
        const SYNC_PUSH_DELAY = 5000, SYNC_POLL_MS = 90000;
        let syncCfg = null;            // { repo: 'owner/name', branch, path, token, device }
        let syncState = {};            // { sha, dirty, lastSync, lastFrom, paused }
        let syncSuppress = 1;          // > 0 = huwag markahan bilang binago (habang nag-i-init o naglalagay ng data mula sa GitHub)
        let syncGen = 0, syncBusy = false, syncAgain = null, syncTimer = null, syncLastPull = 0, syncStatusNow = { kind: 'off', text: '' };

        function syncLoad() {
            try { syncCfg = JSON.parse(localStorage.getItem('nc_syncConfig') || 'null'); } catch (e) { syncCfg = null; }
            try { syncState = JSON.parse(localStorage.getItem('nc_syncState') || '{}') || {}; } catch (e) { syncState = {}; }
        }
        function syncSaveCfg() { if (syncCfg) localStorage.setItem('nc_syncConfig', JSON.stringify(syncCfg)); else localStorage.removeItem('nc_syncConfig'); }
        function syncSaveState() { localStorage.setItem('nc_syncState', JSON.stringify(syncState)); }
        function syncReady() { return !!(syncCfg && syncCfg.repo && syncCfg.token); }
        function syncGuessDevice() { return /iPad|Android|Tablet|Mobile/i.test(navigator.userAgent || '') ? 'Tablet' : 'Laptop'; }

        // tinatawag ng bawat save function (saveData, saveMeetingEditorData, …)
        function syncMarkDirty() {
            if (syncSuppress > 0 || !syncReady()) return;
            syncGen++;
            if (!syncState.dirty) { syncState.dirty = true; syncSaveState(); }
            syncSetStatus(syncState.paused ? 'paused' : 'pending');
            if (syncState.paused) return;
            clearTimeout(syncTimer);
            syncTimer = setTimeout(() => syncRun('push'), SYNC_PUSH_DELAY);
        }

        // ---- status sa header ----
        function syncSetStatus(kind, text) {
            syncStatusNow = { kind, text: text || '' };
            const el = document.getElementById('syncStatus');
            if (!el) return;
            const t = syncState.lastSync ? new Date(syncState.lastSync).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '';
            const L = {
                off: ['☁ Sync off — set up', 'Click to connect GitHub sync'],
                busy: ['⏳ Syncing…', 'Talking to GitHub'],
                ok: [`☁ Synced${t ? ' ' + t : ''}`, text || 'Everything on this device is saved to GitHub'],
                pending: ['● Not synced yet', 'Your latest change will be uploaded in a few seconds'],
                offline: ['⚠ Offline — will sync', text || 'No internet. Changes stay on this device and upload when you are back online.'],
                error: ['⚠ Sync error', text || 'Click for details'],
                paused: ['⏸ Sync paused', 'Both devices changed the data. Click to choose which to keep.']
            }[kind] || ['☁', ''];
            el.textContent = L[0];
            el.title = (kind === 'error' && text ? text : L[1]) + (syncCfg && syncCfg.device ? `\nThis device: ${syncCfg.device}` : '');
            el.className = 'sync-status sync-' + kind;
        }

        // ---- GitHub API ----
        function b64EncodeUtf8(str) {
            const bytes = new TextEncoder().encode(str);
            let bin = '';
            for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
            return btoa(bin);
        }
        function b64DecodeUtf8(b64) {
            const bin = atob(String(b64 || '').replace(/\s/g, ''));
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            return new TextDecoder().decode(bytes);
        }
        function syncFilePath(p) { return String(p).split('/').map(encodeURIComponent).join('/'); }
        async function ghFetch(method, url, body, accept) {
            const res = await fetch(url, {
                method, cache: 'no-store',
                headers: Object.assign({ Accept: accept || 'application/vnd.github+json', Authorization: `Bearer ${syncCfg.token}` },
                    body ? { 'Content-Type': 'application/json' } : {}),
                body: body ? JSON.stringify(body) : undefined
            });
            let json = null, text = '';
            try { text = await res.text(); json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
            return { status: res.status, ok: res.ok, json, text };
        }
        function ghContentsUrl(path, withRef) {
            return `https://api.github.com/repos/${syncCfg.repo}/contents/${syncFilePath(path)}` + (withRef ? `?ref=${encodeURIComponent(syncCfg.branch || 'main')}` : '');
        }
        function ghError(r, what) {
            const msg = (r.json && r.json.message) || '';
            if (r.status === 401) return new Error('The GitHub token is wrong or has expired. Make a new token and paste it in ☁ Sync settings.');
            if (r.status === 403) return new Error(/rate limit/i.test(msg) ? 'GitHub rate limit reached — sync will retry later.' : 'The token has no permission. It needs "Contents: Read and write" on the data repo.');
            if (r.status === 404) return new Error(`Repo "${syncCfg.repo}" (branch "${syncCfg.branch || 'main'}") was not found, or the token cannot see it. Check the spelling, and that the token's "Repository access" includes this repo.`);
            return new Error(`GitHub ${what}: ${r.status} ${msg}`.trim());
        }
        // { exists, sha, file }
        async function ghGetData() {
            const r = await ghFetch('GET', ghContentsUrl(syncCfg.path || 'data.json', true));
            // v73: bagong repo na walang laman — "This repository is empty." → wala pang data (hindi error)
            if ((r.status === 404 || r.status === 409) && r.json && /repository is empty/i.test(r.json.message || '')) return { exists: false, emptyRepo: true };
            if (r.status === 404 && r.json && /not found/i.test(r.json.message || '')) {
                // file wala pa — tiyakin na ang repo mismo ay naaabot
                const repo = await ghFetch('GET', `https://api.github.com/repos/${syncCfg.repo}`);
                if (!repo.ok) throw ghError(repo, 'repo');
                return { exists: false };
            }
            if (!r.ok) throw ghError(r, 'read');
            let text = r.json && r.json.content ? b64DecodeUtf8(r.json.content) : '';
            if (!text) { // > 1 MB: kunin nang raw
                const raw = await ghFetch('GET', ghContentsUrl(syncCfg.path || 'data.json', true), null, 'application/vnd.github.raw+json');
                if (!raw.ok) throw ghError(raw, 'read');
                text = raw.text;
            }
            let file;
            try { file = JSON.parse(text); } catch (e) { throw new Error('data.json on GitHub is not valid JSON. Restore an older version in the repo history.'); }
            if (!file || typeof file.data !== 'object') throw new Error('data.json on GitHub is not tracker data.');
            return { exists: true, sha: r.json.sha, file };
        }
        async function ghPut(path, contentStr, sha, message, noBranch) {
            const body = { message, content: b64EncodeUtf8(contentStr) };
            if (!noBranch) body.branch = syncCfg.branch || 'main'; // v73: sa walang-lamang repo, hayaan ang GitHub na gumawa ng branch
            if (sha) body.sha = sha;
            return ghFetch('PUT', ghContentsUrl(path, false), body);
        }

        // ---- data ----
        function syncCollect() {
            const data = {};
            SYNC_KEYS.forEach(k => { const v = localStorage.getItem(k); if (v != null) { try { data[k] = JSON.parse(v); } catch (e) {} } });
            return data;
        }
        function syncFileFrom(data) {
            return { app: 'pansol-oclm-tracker', format: 1, savedAt: new Date().toISOString(), device: (syncCfg && syncCfg.device) || '', appVersion: APP_VERSION, data };
        }
        function syncHash(data) {
            const str = JSON.stringify(SYNC_KEYS.map(k => data[k] === undefined ? null : data[k]));
            let h = 2166136261;
            for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
            return (h >>> 0).toString(16) + ':' + str.length;
        }
        function syncHasData(data) { return ((data.nc_brothers || []).length + (data.nc_assignments || []).length + (data.nc_people || []).length) > 0; }
        function syncSummary(data) {
            const a = data.nc_assignments || [], md = data.nc_meetingEditorData || {};
            let stu = 0;
            Object.values(md).forEach(w => { if (!w || typeof w !== 'object') return; if ((w.bibleReadingName || '').trim()) stu++; (w.ministryParts || []).forEach(p => { if ((p.name || '').trim()) stu++; }); });
            const last = a.map(x => x.date).filter(Boolean).sort().pop();
            return `${a.length} assignments · ${stu} student names · ${(data.nc_people || []).length} in roster` + (last ? ` · latest week ${shortDate(last)}` : '');
        }
        function syncApplyRemote(file) {
            syncSuppress++;
            try {
                SYNC_KEYS.forEach(k => { if (k in file.data) localStorage.setItem(k, JSON.stringify(file.data[k])); else localStorage.removeItem(k); });
                loadData();
                loadMeetingEditorData();
                undoStack = [];
                render();
            } finally { syncSuppress--; }
        }
        function syncIsEditing() {
            const a = document.activeElement;
            if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName || '') && !(a.closest && a.closest('.sync-modal'))) return true;
            return [...document.querySelectorAll('.fixed.inset-0')].some(m => m.classList && !m.classList.contains('hidden') && m.id !== 'syncModal');
        }
        async function syncBackupCopy(file, label) {
            const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 23);
            const name = `conflicts/${ts} ${String(label || 'copy').replace(/[^\w -]+/g, '')}.json`;
            const r = await ghPut(name, JSON.stringify(file, null, 1), null, `Saved copy (${label}) before choosing which data to keep`);
            if (!r.ok) throw ghError(r, 'save copy');
            return name;
        }

        // ---- ang mismong sync ----
        // mode: 'push' (may binago) | 'pull' (tingnan kung may bago) | 'manual'
        async function syncRun(mode) {
            if (!syncReady()) return;
            if (syncState.paused && mode !== 'manual') return;
            if (syncBusy) { syncAgain = syncAgain === 'manual' ? 'manual' : mode; return; }
            if (typeof navigator !== 'undefined' && navigator.onLine === false) { syncSetStatus('offline'); return; }
            syncBusy = true;
            clearTimeout(syncTimer);
            syncSetStatus('busy');
            try {
                // diretsong upload kapag alam ang huling bersyon (kung may nauna, babagsak ito at titingnan muna)
                if (mode === 'push' && syncState.dirty && syncState.sha) {
                    if (await syncPushNow(syncState.sha)) return;
                }
                syncLastPull = Date.now();
                const r = await ghGetData();
                const local = syncCollect();
                if (!r.exists) {
                    if (syncHasData(local)) { await syncPushNow(null, r.emptyRepo); }
                    else syncSetStatus('ok', 'Connected. Nothing to upload yet.');
                    return;
                }
                const sameData = syncHash(local) === syncHash(r.file.data);
                if (r.sha === syncState.sha || sameData) {
                    syncState.sha = r.sha;
                    if (sameData) { syncState.dirty = false; syncState.lastSync = new Date().toISOString(); syncSaveState(); syncSetStatus('ok'); return; }
                    syncSaveState();
                    if (syncState.dirty) { await syncPushNow(r.sha); } else { syncSetStatus('ok'); }
                    return;
                }
                // may bagong data sa GitHub
                const firstTime = !syncState.sha;
                if (!firstTime && !syncState.dirty) {
                    if (mode !== 'manual' && syncIsEditing()) { syncSetStatus('pending', 'New data on GitHub — it will load when you finish editing.'); return; }
                    syncApplyRemote(r.file);
                    Object.assign(syncState, { sha: r.sha, dirty: false, lastSync: new Date().toISOString(), lastFrom: r.file.device || '' });
                    syncSaveState();
                    syncSetStatus('ok', `Updated with changes from ${r.file.device || 'another device'}`);
                    return;
                }
                if (firstTime && !syncHasData(local)) {
                    syncApplyRemote(r.file);
                    Object.assign(syncState, { sha: r.sha, dirty: false, lastSync: new Date().toISOString(), lastFrom: r.file.device || '' });
                    syncSaveState(); syncSetStatus('ok', 'Loaded the data from GitHub');
                    return;
                }
                const choice = await syncAskWhich(firstTime, local, r.file);
                if (choice === 'remote') {
                    const kept = await syncBackupCopy(syncFileFrom(local), `${(syncCfg.device || 'this device')} (not kept)`);
                    syncApplyRemote(r.file);
                    Object.assign(syncState, { sha: r.sha, dirty: false, paused: false, lastSync: new Date().toISOString(), lastFrom: r.file.device || '' });
                    syncSaveState();
                    syncSetStatus('ok', `Using the GitHub data. This device's old data was saved to ${kept} in the repo.`);
                    appToast(`☁ Using the data from GitHub (${r.file.device || 'other device'}).\nThis device's previous data was saved in the repo as "${kept}".`, 'ok', 15000);
                } else if (choice === 'local') {
                    const kept = await syncBackupCopy(r.file, `${r.file.device || 'GitHub'} (not kept)`);
                    syncState.paused = false; syncState.dirty = true; syncSaveState();
                    await syncPushNow(r.sha);
                    appToast(`☁ Uploaded this device's data to GitHub.\nThe data that was on GitHub was saved in the repo as "${kept}".`, 'ok', 15000);
                } else {
                    syncState.paused = true; syncSaveState(); syncSetStatus('paused');
                }
            } catch (e) {
                if (e instanceof TypeError || (typeof navigator !== 'undefined' && navigator.onLine === false)) syncSetStatus('offline');
                else syncSetStatus('error', e.message || String(e));
            } finally {
                syncBusy = false;
                const again = syncAgain; syncAgain = null;
                if (again) setTimeout(() => syncRun(again), 300);
                else if (syncState.dirty && !syncState.paused && syncStatusNow.kind !== 'error' && syncStatusNow.kind !== 'offline') { clearTimeout(syncTimer); syncTimer = setTimeout(() => syncRun('push'), SYNC_PUSH_DELAY); }
            }
        }
        // true = na-upload; false = may mas bagong bersyon sa GitHub (titingnan muna)
        async function syncPushNow(sha, emptyRepo) {
            const gen = syncGen;
            const data = syncCollect();
            const r = await ghPut(syncCfg.path || 'data.json', JSON.stringify(syncFileFrom(data), null, 1), sha,
                `Update from ${syncCfg.device || 'device'} — ${new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila' })}`, !!emptyRepo);
            if (r.status === 409 || r.status === 422) return false;
            if (!r.ok) throw ghError(r, 'save');
            syncState.sha = r.json && r.json.content ? r.json.content.sha : null;
            if (gen === syncGen) syncState.dirty = false;
            syncState.lastSync = new Date().toISOString();
            syncSaveState();
            syncSetStatus(syncState.dirty ? 'pending' : 'ok');
            return true;
        }

        // ---- tanong: aling data ang itatago (sariling window, hindi pop-up ng browser) ----
        function syncAskWhich(firstTime, local, remoteFile) {
            return new Promise(resolve => {
                document.getElementById('syncChoice')?.remove();
                const when = remoteFile.savedAt ? new Date(remoteFile.savedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
                const box = document.createElement('div');
                box.id = 'syncChoice';
                box.className = 'sync-overlay';
                box.innerHTML = `<div class="sync-modal sync-choice">
                    <h3>${firstTime ? '☁ GitHub already has data' : '☁ Both devices changed the data'}</h3>
                    <p>${firstTime ? 'This device also has data. Which one should both devices use from now on?'
                        : 'This device has changes that are not on GitHub yet, and GitHub has newer changes from another device. Which one should be kept?'}</p>
                    <div class="sync-opt"><b>This device${syncCfg.device ? ` (${escHtml(syncCfg.device)})` : ''}</b><span>${escHtml(syncSummary(local))}</span></div>
                    <div class="sync-opt"><b>GitHub${remoteFile.device ? ` — from ${escHtml(remoteFile.device)}` : ''}${when ? `, ${escHtml(when)}` : ''}</b><span>${escHtml(syncSummary(remoteFile.data))}</span></div>
                    <p class="sync-muted">The one you don't choose is saved in the repo's <b>conflicts</b> folder, so nothing is lost.</p>
                    <div class="sync-btns">
                        <button class="btn-primary" data-v="remote">Use GitHub data</button>
                        <button class="btn-secondary" data-v="local">Keep this device's data</button>
                        <button class="btn-secondary" data-v="later">Decide later</button>
                    </div></div>`;
                box.querySelectorAll('button[data-v]').forEach(b => b.onclick = () => { box.remove(); resolve(b.dataset.v); });
                document.body.appendChild(box);
            });
        }

        // ---- settings window ----
        function openSyncPanel() {
            document.getElementById('syncModal')?.remove();
            const c = syncCfg || { repo: '', branch: 'main', path: 'data.json', token: '', device: syncGuessDevice() };
            const box = document.createElement('div');
            box.id = 'syncModal';
            box.className = 'sync-overlay';
            const st = syncStatusNow;
            box.innerHTML = `<div class="sync-modal">
                <div class="sync-head"><h3>☁ GitHub Sync</h3><button class="sync-x" title="Close">✕</button></div>
                <p class="sync-muted">Keeps the tracker data the same on your laptop and tablet. Uses a <b>private</b> GitHub repo (only the data — not the app).</p>
                ${syncReady() ? `<div class="sync-now sync-${st.kind}">${escHtml(document.getElementById('syncStatus')?.textContent || '')}${st.text ? ' — ' + escHtml(st.text) : ''}</div>` : ''}
                <label>Data repo (owner/name)<input id="syncRepo" type="text" placeholder="yourname/pansol-data" value="${escHtml(c.repo || '')}"></label>
                <div class="sync-row">
                    <label>Branch<input id="syncBranch" type="text" value="${escHtml(c.branch || 'main')}"></label>
                    <label>This device's name<input id="syncDevice" type="text" placeholder="Laptop / Tablet" value="${escHtml(c.device || '')}"></label>
                </div>
                <label>Token<input id="syncToken" type="password" placeholder="github_pat_…" value="${escHtml(c.token || '')}" autocomplete="off"></label>
                <details class="sync-help"><summary>How to make the repo and token (once)</summary>
                    <ol>
                        <li>On github.com: <b>New repository</b> → name it e.g. <i>pansol-data</i> → choose <b>Private</b> → Create.</li>
                        <li>Profile picture → <b>Settings</b> → <b>Developer settings</b> → <b>Personal access tokens</b> → <b>Fine-grained tokens</b> → <b>Generate new token</b>.</li>
                        <li>Expiration: up to 1 year. <b>Repository access</b>: <i>Only select repositories</i> → pansol-data.</li>
                        <li><b>Permissions</b> → Repository permissions → <b>Contents: Read and write</b>. Generate, then copy the token.</li>
                        <li>Paste it here on <b>each</b> device (laptop and tablet). The token stays on this device only.</li>
                    </ol></details>
                <div class="sync-btns">
                    <button class="btn-primary" id="syncConnectBtn">${syncReady() ? 'Save & sync now' : 'Connect & sync'}</button>
                    ${syncReady() ? '<button class="btn-secondary" id="syncDisconnectBtn">Disconnect this device</button>' : ''}
                </div>
                <div id="syncMsg" class="sync-msg"></div></div>`;
            document.body.appendChild(box);
            box.querySelector('.sync-x').onclick = () => box.remove();
            box.querySelector('#syncConnectBtn').onclick = () => syncConnect();
            const dc = box.querySelector('#syncDisconnectBtn');
            if (dc) dc.onclick = () => {
                syncCfg = null; syncState = {}; syncSaveCfg(); localStorage.removeItem('nc_syncState'); clearTimeout(syncTimer);
                syncSetStatus('off'); box.remove();
                appToast('This device is no longer synced. Its data stays on this device.', 'info', 10000);
            };
        }
        async function syncConnect() {
            const v = id => (document.getElementById(id)?.value || '').trim();
            const msg = t => { const m = document.getElementById('syncMsg'); if (m) m.textContent = t; };
            const repo = v('syncRepo').replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
            if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { msg('Type the repo as owner/name, e.g. yourname/pansol-data'); return; }
            const token = v('syncToken');
            if (!token) { msg('Paste the token first.'); return; }
            const prev = syncCfg;
            const changedRepo = !prev || prev.repo !== repo || (prev.branch || 'main') !== (v('syncBranch') || 'main');
            syncCfg = { repo, branch: v('syncBranch') || 'main', path: (prev && prev.path) || 'data.json', token, device: v('syncDevice') || syncGuessDevice() };
            msg('Checking the repo…');
            try {
                const r = await ghFetch('GET', `https://api.github.com/repos/${repo}`);
                if (!r.ok) throw ghError(r, 'repo');
                if (r.json && r.json.private === false) { syncCfg = prev; msg('⚠ This repo is PUBLIC — anyone could see the names. Make it Private on GitHub (Settings → Danger Zone → Change visibility), then try again.'); return; }
                if (r.json && r.json.permissions && r.json.permissions.push === false) throw new Error('The token can read but not write. Give it "Contents: Read and write".');
            } catch (e) {
                syncCfg = prev;
                msg(e instanceof TypeError ? '⚠ Could not reach GitHub. Check the internet connection.' : '⚠ ' + (e.message || e));
                return;
            }
            if (changedRepo) syncState = {};
            syncState.paused = false;
            syncSaveCfg(); syncSaveState();
            // v73: manatiling bukas ang window hanggang gumana ang unang sync; kapag may error, dito ipapakita
            const btn = document.getElementById('syncConnectBtn');
            if (btn) btn.disabled = true;
            msg('Syncing with GitHub…');
            await syncRun('manual');
            if (btn) btn.disabled = false;
            if (syncStatusNow.kind === 'ok') {
                document.getElementById('syncModal')?.remove();
                appToast('☁ GitHub sync is on for this device.', 'ok', 8000);
            } else if (syncStatusNow.kind === 'paused') {
                document.getElementById('syncModal')?.remove();
            } else {
                msg('⚠ ' + (syncStatusNow.text || (syncStatusNow.kind === 'offline' ? 'No internet — check the connection and try again.' : 'Sync did not finish.')) +
                    '\nFix the repo or token above, then click the button again.');
            }
        }

        function syncInit() {
            syncLoad();
            const ver = document.getElementById('appVersion');
            if (ver && !document.getElementById('syncStatus') && ver.parentNode && ver.insertAdjacentElement) {
                const el = document.createElement('span');
                el.id = 'syncStatus';
                // v73: kapag may error, buksan ang settings (makikita ang dahilan at maaayos ang repo/token)
                el.onclick = () => {
                    if (syncReady() && (syncState.paused || syncStatusNow.kind === 'offline' || syncStatusNow.kind === 'pending')) syncRun('manual');
                    else openSyncPanel();
                };
                el.oncontextmenu = e => { e.preventDefault(); openSyncPanel(); };
                ver.insertAdjacentElement('afterend', el);
            }
            syncSuppress = 0;
            if (!syncReady()) { syncSetStatus('off'); return; }
            syncSetStatus(syncState.paused ? 'paused' : syncState.dirty ? 'pending' : 'ok');
            syncRun('pull');
            document.addEventListener('visibilitychange', () => {
                if (!syncReady()) return;
                if (document.visibilityState === 'visible') { if (Date.now() - syncLastPull > 15000) syncRun('pull'); }
                else if (syncState.dirty) syncRun('push');
            });
            window.addEventListener('online', () => { if (syncReady()) syncRun(syncState.dirty ? 'push' : 'pull'); });
            window.addEventListener('offline', () => { if (syncReady()) syncSetStatus('offline'); });
            setInterval(() => { if (syncReady() && document.visibilityState === 'visible' && !syncState.dirty) syncRun('pull'); }, SYNC_POLL_MS);
        }

        // Initialize on load
        init();
