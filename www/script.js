// Firebase Database API
class FirebaseDatabase {
    constructor() {
        this.isOnline = navigator.onLine;
        this.pendingChanges = [];
        this.currentUser = null;
        this.setupOnlineListener();
        this.setupFirebaseAuth();
    }

    setupOnlineListener() {
        window.addEventListener('online', () => {
            this.isOnline = true;
            this.syncPendingChanges();
        });
        window.addEventListener('offline', () => {
            this.isOnline = false;
        });
    }

    setupFirebaseAuth() {
        // Firebase yüklenene kadar bekle
        document.addEventListener('firebaseReady', () => {
            // Redirect sonucunu kontrol et
            this.checkRedirectResult();
            
            window.firebaseFunctions.onAuthStateChanged(window.firebaseAuth, (user) => {
                this.currentUser = user;
                if (user) {
                    console.log('🔥 User signed in:', user.email);
                    // Kullanıcı giriş yaptığında verileri yükle
                    this.loadUserData();
                } else {
                    console.log('🔥 User signed out');
                    this.currentUser = null;
                }
                updateLoginUI();
            });
        });
    }

    async signInWithGoogle() {
        // Mobil uygulamada (Cordova) çalışıyorsa native plugin kullan
        if (window.cordova && window.plugins && window.plugins.googleplus) {
            try {
                console.log('📱 Using native Google+ plugin for mobile...');
                
                return new Promise((resolve, reject) => {
                    window.plugins.googleplus.login(
                        {
                            'webClientId': '255672373673-icbhefcaia3jt7totsct9bo2qbctkpca.apps.googleusercontent.com',
                            'offline': true
                        },
                        async (userData) => {
                            console.log('📱 Native login success:', userData.email);
                            
                            // Firebase'e ID token ile giriş yap
                            try {
                                const credential = window.firebase.auth.GoogleAuthProvider.credential(userData.idToken);
                                await window.firebaseAuth.signInWithCredential(credential);
                                console.log('🔥 Firebase auth with credential successful');
                                resolve(true);
                            } catch (firebaseError) {
                                console.error('🔥 Firebase credential error:', firebaseError);
                                alert('Firebase girişi başarısız: ' + firebaseError.message);
                                reject(false);
                            }
                        },
                        (error) => {
                            console.error('📱 Native login failed:', error);
                            alert('Google giriş hatası: ' + error);
                            reject(false);
                        }
                    );
                });
            } catch (error) {
                console.error('📱 Native plugin error:', error);
                alert('Plugin hatası: ' + error);
                return false;
            }
        }
        
        // Web ortamında Firebase redirect kullan
        if (!window.firebaseAuth || !window.firebaseProvider) {
            console.error('Firebase not initialized');
            return false;
        }

        try {
            // Web/Replit'te redirect kullan
            await window.firebaseFunctions.signInWithRedirect(window.firebaseAuth, window.firebaseProvider);
            console.log('🔥 Redirecting to Google login...');
            return true;
        } catch (error) {
            console.error('🔥 Login failed:', error);
            alert('Hata detayı: ' + (error.code || error.message));
            return false;
        }
    }

    async checkRedirectResult() {
        if (!window.firebaseAuth) return;
        
        try {
            const result = await window.firebaseFunctions.getRedirectResult(window.firebaseAuth);
            if (result && result.user) {
                this.currentUser = result.user;
                console.log('🔥 Login successful via redirect:', result.user.email);
                this.loadUserData();
                updateLoginUI();
            }
        } catch (error) {
            console.error('🔥 Redirect result error:', error);
        }
    }

    async signOut() {
        if (!window.firebaseAuth) return;
        
        try {
            await window.firebaseFunctions.signOut(window.firebaseAuth);
            this.currentUser = null;
            console.log('🔥 Sign out successful');
        } catch (error) {
            console.error('🔥 Sign out failed:', error);
        }
    }

    async syncToDatabase(dataType, data) {
        if (!this.currentUser) {
            this.pendingChanges.push({ dataType, data });
            return;
        }

        if (!this.isOnline) {
            this.pendingChanges.push({ dataType, data });
            return;
        }

        try {
            const userId = this.currentUser.uid;
            const docRef = window.firebaseFunctions.doc(window.firebaseDB, `users/${userId}/data`, dataType);
            await window.firebaseFunctions.setDoc(docRef, { data: data, updatedAt: new Date() });
            console.log(`🔥 ${dataType} synced to Firebase`);
        } catch (error) {
            console.log('🔥 Firebase sync failed, saving for later:', error);
            this.pendingChanges.push({ dataType, data });
        }
    }

    async loadFromDatabase() {
        if (!this.currentUser || !this.isOnline) return null;
        
        try {
            const userId = this.currentUser.uid;
            const userDataRef = window.firebaseFunctions.collection(window.firebaseDB, `users/${userId}/data`);
            const querySnapshot = await window.firebaseFunctions.getDocs(userDataRef);
            
            const userData = {};
            querySnapshot.forEach((doc) => {
                userData[doc.id] = doc.data().data;
            });
            
            console.log('🔥 Data loaded from Firebase');
            return {
                schools: userData.schools || [],
                criteriaByGrade: userData.criteria || {5: [], 6: [], 7: [], 8: []},
                exams: userData.exams || []
            };
        } catch (error) {
            console.log('🔥 Firebase load failed, using localStorage:', error);
            return null;
        }
    }

    async loadUserData() {
        // Firebase'den veri yükle
        const dbData = await this.loadFromDatabase();
        
        if (dbData) {
            appState.schools = dbData.schools || [];
            appState.criteriaByGrade = dbData.criteriaByGrade || {5: [], 6: [], 7: [], 8: []};
            appState.exams = dbData.exams || [];
            
            // LocalStorage'a backup kaydet
            localStorage.setItem('okulYonetimSistemi', JSON.stringify({
                schools: appState.schools,
                criteriaByGrade: appState.criteriaByGrade,
                exams: appState.exams
            }));
            
            // UI'yi güncelle
            updateAllUI();
        }
    }

    async syncPendingChanges() {
        while (this.pendingChanges.length > 0 && this.isOnline && this.currentUser) {
            const change = this.pendingChanges.shift();
            await this.syncToDatabase(change.dataType, change.data);
        }
    }

    isUserSignedIn() {
        return this.currentUser !== null;
    }
}

// Database instance - Firebase tabanlı
const dbSync = new FirebaseDatabase();

// Uygulama durumu (state)
let appState = {
    currentPage: 'anasayfa',
    currentTab: 'schools',
    selectedSchoolIndex: null,
    selectedGrade: null,
    selectedSchoolForClass: null,
    selectedClassForStudents: null,
    schools: [],
    criteriaByGrade: {
        5: [],
        6: [],
        7: [],
        8: []
    },
    exams: [],
    selectedCriteria: [],
    selectedCriteriaWithDeadlines: [],
    currentExamScores: {}
};

// Veri yükleme (Database + LocalStorage hybrid)
async function loadAppState() {
    // Önce database'den yüklemeyi dene
    const dbData = await dbSync.loadFromDatabase();
    
    if (dbData) {
        // Database'den yüklendi
        appState.schools = dbData.schools || [];
        appState.criteriaByGrade = dbData.criteriaByGrade || {5: [], 6: [], 7: [], 8: []};
        appState.exams = dbData.exams || [];
        
        // LocalStorage'a da backup olarak kaydet
        localStorage.setItem('okulYonetimSistemi', JSON.stringify({
            schools: appState.schools,
            criteriaByGrade: appState.criteriaByGrade,
            exams: appState.exams
        }));
    } else {
        // Database başarısızsa localStorage'dan yükle
        const savedState = localStorage.getItem('okulYonetimSistemi');
        if (savedState) {
            const parsed = JSON.parse(savedState);
            appState.schools = parsed.schools || [];
            appState.criteriaByGrade = parsed.criteriaByGrade || {5: [], 6: [], 7: [], 8: []};
            appState.exams = parsed.exams || [];
            
            // LocalStorage'daki veriyi database'e sync et
            dbSync.syncToDatabase('schools', appState.schools);
            dbSync.syncToDatabase('criteria', appState.criteriaByGrade);
            dbSync.syncToDatabase('exams', appState.exams);
        }
    }
    
    // Diğer state değerlerini sıfırla
    appState.selectedCriteria = [];
    appState.selectedCriteriaWithDeadlines = [];
    appState.currentExamScores = {};
}

// Veri kaydetme (Database + LocalStorage hybrid)
function saveAppState() {
    const stateToSave = {
        schools: appState.schools,
        criteriaByGrade: appState.criteriaByGrade,
        exams: appState.exams
    };
    
    // LocalStorage'a kaydet (offline backup)
    localStorage.setItem('okulYonetimSistemi', JSON.stringify(stateToSave));
    
    // Database'e sync et
    dbSync.syncToDatabase('schools', appState.schools);
    dbSync.syncToDatabase('criteria', appState.criteriaByGrade);
    dbSync.syncToDatabase('exams', appState.exams);
}

// Tüm UI elemanlarını güncelle
function updateAllUI() {
    // Mevcut sayfa göre UI'yi güncelle
    if (appState.currentPage === 'okul-ekle') {
        updateSchoolList();
        updateSchoolSelectForClass();
    } else if (appState.currentPage === 'sinav-olustur') {
        updateExamSchools();
        updateExamsList();
    } else if (appState.currentPage === 'sinavlarim') {
        updateMyExamsList();
    } else if (appState.currentPage === 'rapor-al') {
        updateReportExamSelect();
    } else if (appState.currentPage === 'sinif-kriterleri') {
        updateCriteriaList();
    }
}

// Google ile giriş yap fonksiyonu
async function loginWithGoogle() {
    const success = await dbSync.signInWithGoogle();
    if (success) {
        updateLoginUI();
    } else {
        alert('Giriş yapılamadı. Lütfen tekrar deneyin.');
    }
}

// Çıkış yap fonksiyonu  
async function logout() {
    await dbSync.signOut();
    updateLoginUI();
    // Verileri temizle
    appState.schools = [];
    appState.criteriaByGrade = {5: [], 6: [], 7: [], 8: []};
    appState.exams = [];
    updateAllUI();
}

// Giriş durumuna göre UI'yi güncelle
function updateLoginUI() {
    const loginSection = document.getElementById('login-section');
    const mainApp = document.getElementById('main-app-content');
    const userInfo = document.getElementById('user-info');
    
    if (dbSync.isUserSignedIn()) {
        if (loginSection) loginSection.style.display = 'none';
        if (mainApp) mainApp.style.display = 'block';
        if (userInfo) {
            userInfo.innerHTML = `
                <div style="text-align: center; margin: 10px 0;">
                    <small>👤 ${dbSync.currentUser.email}</small>
                    <button onclick="logout()" style="margin-left: 10px; font-size: 12px;">Çıkış</button>
                </div>
            `;
        }
    } else {
        if (loginSection) loginSection.style.display = 'block';
        if (mainApp) mainApp.style.display = 'none';
        if (userInfo) userInfo.innerHTML = '';
    }
}

// Sayfa geçişleri
function navigateTo(page) {
    // Tüm sayfaları gizle ve scrollable sınıfını kaldır
    document.querySelectorAll('.page').forEach(p => {
        p.classList.add('hidden');
        p.classList.remove('scrollable');
    });
    
    // Seçili sayfayı göster
    document.getElementById(page).classList.remove('hidden');
    
    // Compact mode toggle for okul-ekle
    if (page === 'okul-ekle') {
        document.body.classList.add('compact');
        document.body.classList.remove('allow-scroll');
    } else {
        document.body.classList.remove('compact');
    }
    
    // Scrollbar gerekli sayfalara scrollable sınıfı ekle
    if (page === 'sinav-olustur' || page === 'sinif-kriterleri' || page === 'sinavlarim' || page === 'rapor-al' || page === 'sinav-puanlama' || page === 'sinif-yonetimi') {
        document.getElementById(page).classList.add('scrollable');
    }
    
    appState.currentPage = page;
    
    // Sayfa yüklendiğinde güncelleme
    if (page === 'okul-ekle') {
        updateSchoolList();
        updateSchoolSelectForClass();
    } else if (page === 'sinav-olustur') {
        updateExamSchools();
        updateExamsList();
    } else if (page === 'sinavlarim') {
        updateMyExamsList();
    } else if (page === 'rapor-al') {
        updateReportExamSelect();
    }
}

// Tab değiştirme
function switchTab(tabName) {
    const tabs = document.querySelectorAll('.tab');
    const tabContents = document.querySelectorAll('.tab-content');
    
    tabs.forEach(tab => tab.classList.remove('active'));
    tabContents.forEach(content => content.classList.add('hidden'));
    
    document.querySelector(`[onclick="switchTab('${tabName}')"]`).classList.add('active');
    
    if (tabName === 'schools') {
        document.getElementById('school-management').classList.remove('hidden');
        updateSchoolList();
    } else if (tabName === 'classes') {
        document.getElementById('class-management').classList.remove('hidden');
        updateSchoolSelectForClass();
    }
    
    appState.currentTab = tabName;
}

// Okul yönetimi
function addSchool() {
    const schoolNameInput = document.getElementById('school-name');
    const schoolName = schoolNameInput.value.trim().toLocaleUpperCase('tr-TR');
    
    if (schoolName) {
        const newSchool = {
            name: schoolName,
            classes: [],
            id: Date.now()
        };
        
        appState.schools.push(newSchool);
        schoolNameInput.value = '';
        updateSchoolList();
        saveAppState();
    }
}

function deleteSchool(index) {
    if (confirm('Bu okulu silmek istediğinizden emin misiniz? Tüm sınıfları ve öğrencileri silinecektir.')) {
        appState.schools.splice(index, 1);
        updateSchoolList();
        updateSchoolSelectForClass();
        saveAppState();
    }
}

function updateSchoolList() {
    const schoolsList = document.getElementById('schools-list');
    const schoolCount = document.getElementById('school-count');
    
    schoolCount.textContent = appState.schools.length;
    
    if (appState.schools.length === 0) {
        schoolsList.innerHTML = '<div class="list-item" style="font-style: italic; color: #666;">Henüz okul eklenmedi.</div>';
        return;
    }
    
    schoolsList.innerHTML = appState.schools.map((school, index) => `
        <div class="school-item">
            <div class="school-header">
                <div>
                    <div class="school-name">${school.name}</div>
                    <div class="class-count">${school.classes.length} sınıf</div>
                </div>
                <div class="action-buttons">
                    <button class="small-button view-button" onclick="selectSchoolForClassManagement(${index})">
                        Sınıfları Görüntüle
                    </button>
                    <button class="small-button delete-button" onclick="deleteSchool(${index})">
                        Sil
                    </button>
                </div>
            </div>
        </div>
    `).join('');
}

// Sınıf yönetimi
function selectSchoolForClassManagement(schoolIndex) {
    switchTab('classes');
    document.getElementById('selected-school').value = schoolIndex;
    selectSchoolForClass();
}

function updateSchoolSelectForClass() {
    const select = document.getElementById('selected-school');
    select.innerHTML = '<option value="">Okul seçiniz...</option>' +
        appState.schools.map((school, index) => 
            `<option value="${index}">${school.name}</option>`
        ).join('');
}

function selectSchoolForClass() {
    const selectedIndex = document.getElementById('selected-school').value;
    appState.selectedSchoolForClass = selectedIndex !== '' ? parseInt(selectedIndex) : null;
    
    const classManager = document.getElementById('class-manager');
    
    if (appState.selectedSchoolForClass !== null) {
        classManager.classList.remove('hidden');
        updateClassList();
    } else {
        classManager.classList.add('hidden');
    }
}

function addClass() {
    const classNameInput = document.getElementById('class-name');
    const className = classNameInput.value.trim().toLocaleUpperCase('tr-TR');
    
    if (className && appState.selectedSchoolForClass !== null) {
        const newClass = {
            name: className,
            students: [],
            id: Date.now()
        };
        
        appState.schools[appState.selectedSchoolForClass].classes.push(newClass);
        classNameInput.value = '';
        updateClassList();
        updateSchoolList(); // Ana listeyı de güncelle
        saveAppState();
    }
}

function deleteClass(classIndex) {
    if (confirm('Bu sınıfı silmek istediğinizden emin misiniz? Tüm öğrencileri silinecektir.')) {
        appState.schools[appState.selectedSchoolForClass].classes.splice(classIndex, 1);
        updateClassList();
        updateSchoolList();
        saveAppState();
    }
}

function updateClassList() {
    if (appState.selectedSchoolForClass === null) return;
    
    const school = appState.schools[appState.selectedSchoolForClass];
    const classesList = document.getElementById('classes-list');
    const classCount = document.getElementById('class-count');
    
    classCount.textContent = school.classes.length;
    
    if (school.classes.length === 0) {
        classesList.innerHTML = '<div class="list-item" style="font-style: italic; color: #666;">Bu okulda henüz sınıf bulunmuyor.</div>';
        return;
    }
    
    classesList.innerHTML = school.classes.map((classItem, index) => `
        <div class="class-item">
            <div>
                <span class="class-name">${classItem.name}</span>
                <div class="student-count">
                    ${(classItem.students || []).length} öğrenci
                </div>
            </div>
            <div class="action-buttons">
                <button class="small-button view-button" onclick="navigateToStudentManagement(${appState.selectedSchoolForClass}, ${index})">
                    Öğrenci Yönet
                </button>
                <button class="small-button delete-button" onclick="deleteClass(${index})">
                    Sınıfı Sil
                </button>
            </div>
        </div>
    `).join('');
}

// Kriter yönetimi
function navigateToGradeCriteria(grade) {
    appState.selectedGrade = grade;
    document.getElementById('criteria-grade').textContent = grade;
    document.getElementById('criteria-grade-title').textContent = grade;
    navigateTo('sinif-kriterleri');
    updateCriteriaList();
}

function addCriteria() {
    const criteriaInput = document.getElementById('criteria-text');
    const criteriaText = criteriaInput.value.trim().toLocaleUpperCase('tr-TR');
    
    if (criteriaText && appState.selectedGrade) {
        appState.criteriaByGrade[appState.selectedGrade].push(criteriaText);
        criteriaInput.value = '';
        updateCriteriaList();
        saveAppState();
    }
}

function deleteCriteria(index) {
    if (confirm('Bu kriteri silmek istediğinizden emin misiniz?')) {
        appState.criteriaByGrade[appState.selectedGrade].splice(index, 1);
        updateCriteriaList();
        saveAppState();
    }
}

function updateCriteriaList() {
    if (!appState.selectedGrade) return;
    
    const criteriaList = document.getElementById('criteria-list');
    const criteriaCount = document.getElementById('criteria-count');
    const criteria = appState.criteriaByGrade[appState.selectedGrade];
    
    criteriaCount.textContent = criteria.length;
    
    if (criteria.length === 0) {
        criteriaList.innerHTML = `<div class="list-item" style="font-style: italic; color: #666;">Henüz ${appState.selectedGrade}. sınıf için kriter eklenmedi.</div>`;
        return;
    }
    
    criteriaList.innerHTML = criteria.map((criteriaItem, index) => `
        <div class="list-item" style="display: flex; justify-content: space-between; align-items: center;">
            <div>
                <strong>Kriter ${index + 1}:</strong> ${criteriaItem}
            </div>
            <button class="small-button delete-button" onclick="deleteCriteria(${index})" style="margin-left: 10px;">
                Sil
            </button>
        </div>
    `).join('');
}

// Öğrenci yönetimi
function navigateToStudentManagement(schoolIndex, classIndex) {
    appState.selectedSchoolIndex = schoolIndex;
    appState.selectedClassIndex = classIndex;
    
    const school = appState.schools[schoolIndex];
    const classItem = school.classes[classIndex];
    
    document.getElementById('student-school-name').textContent = school.name;
    document.getElementById('student-class-name').textContent = classItem.name;
    
    navigateTo('sinif-yonetimi');
    updateStudentsList();
}

function addStudent() {
    const numberInput = document.getElementById('student-number');
    const nameInput = document.getElementById('student-name');
    const number = numberInput.value.trim();
    const name = nameInput.value.trim().toLocaleUpperCase('tr-TR');
    
    if (number && name && appState.selectedSchoolIndex !== null && appState.selectedClassIndex !== null) {
        const student = {
            number: number,
            name: name,
            id: Date.now()
        };
        
        const classItem = appState.schools[appState.selectedSchoolIndex].classes[appState.selectedClassIndex];
        if (!classItem.students) classItem.students = [];
        classItem.students.push(student);
        
        numberInput.value = '';
        nameInput.value = '';
        updateStudentsList();
        saveAppState();
    }
}

function deleteStudent(studentId) {
    if (confirm('Bu öğrenciyi silmek istediğinizden emin misiniz?')) {
        const classItem = appState.schools[appState.selectedSchoolIndex].classes[appState.selectedClassIndex];
        classItem.students = classItem.students.filter(s => s.id !== studentId);
        updateStudentsList();
        saveAppState();
    }
}

function uploadStudentFile() {
    const fileInput = document.getElementById('student-file');
    const file = fileInput.files[0];
    
    if (file && file.type === 'text/plain') {
        const reader = new FileReader();
        reader.onload = function(e) {
            const content = e.target.result;
            parseAndAddStudents(content);
        };
        reader.readAsText(file, 'UTF-8');
    } else {
        alert('Lütfen .txt uzantılı bir dosya seçin.');
    }
}

function parseAndAddStudents(content) {
    const lines = content.split('\n').filter(line => line.trim());
    const newStudents = [];
    
    lines.forEach(line => {
        const parts = line.trim().split('\t');
        if (parts.length >= 2) {
            const number = parts[0].trim().replace(/[^0-9]/g, ''); // Sadece rakamlar
            const name = parts[1].trim().toLocaleUpperCase('tr-TR');
            if (number && name) {
                newStudents.push({
                    number: number,
                    name: name,
                    id: Date.now() + Math.random()
                });
            }
        }
    });
    
    if (newStudents.length > 0) {
        const classItem = appState.schools[appState.selectedSchoolIndex].classes[appState.selectedClassIndex];
        if (!classItem.students) classItem.students = [];
        classItem.students.push(...newStudents);
        
        updateStudentsList();
        saveAppState();
        alert(`${newStudents.length} öğrenci başarıyla eklendi.`);
    } else {
        alert('Dosyada geçerli öğrenci bilgisi bulunamadı. Format: Numara[TAB]Ad Soyad');
    }
}

function updateStudentsList() {
    if (appState.selectedSchoolIndex === null || appState.selectedClassIndex === null) return;
    
    const classItem = appState.schools[appState.selectedSchoolIndex].classes[appState.selectedClassIndex];
    const students = classItem.students || [];
    const studentsList = document.getElementById('students-list');
    const studentsCount = document.getElementById('students-count');
    
    studentsCount.textContent = students.length;
    
    if (students.length === 0) {
        studentsList.innerHTML = '<div class="list-item" style="font-style: italic; color: #666;">Bu sınıfta henüz öğrenci bulunmuyor.</div>';
        return;
    }
    
    studentsList.innerHTML = students.map(student => `
        <div class="student-item">
            <div class="student-info">
                <span class="student-number">#${student.number}</span>
                <span class="student-name">${student.name}</span>
            </div>
            <button class="small-button delete-button" onclick="deleteStudent('${student.id}')">
                Sil
            </button>
        </div>
    `).join('');
}

// Sınav yönetimi
function updateExamSchools() {
    const select = document.getElementById('exam-school');
    select.innerHTML = '<option value="">Okul seçiniz...</option>' +
        appState.schools.map((school, index) => 
            `<option value="${index}">${school.name}</option>`
        ).join('');
}

function updateExamClasses() {
    const schoolIndex = document.getElementById('exam-school').value;
    const classSelect = document.getElementById('exam-class');
    
    if (schoolIndex === '') {
        classSelect.innerHTML = '<option value="">Sınıf seçiniz...</option>';
        classSelect.disabled = true;
        return;
    }
    
    const school = appState.schools[parseInt(schoolIndex)];
    classSelect.disabled = false;
    classSelect.innerHTML = '<option value="">Sınıf seçiniz...</option>' +
        school.classes.map((classItem, index) => 
            `<option value="${index}">${classItem.name}</option>`
        ).join('');
}

function updateExamCriteria() {
    const grade = document.getElementById('exam-grade').value;
    const criteriaSection = document.getElementById('criteria-selection-section');
    const criteriaDiv = document.getElementById('criteria-selection');
    
    if (grade === '') {
        criteriaSection.classList.add('hidden');
        return;
    }
    
    const criteria = appState.criteriaByGrade[grade] || [];
    
    if (criteria.length === 0) {
        criteriaSection.classList.add('hidden');
        alert(`${grade}. sınıf için henüz kriter eklenmemiş. Lütfen önce kriterler bölümünden kriter ekleyiniz.`);
        return;
    }
    
    criteriaSection.classList.remove('hidden');
    appState.selectedCriteria = [];
    appState.selectedCriteriaWithDeadlines = [];
    
    criteriaDiv.innerHTML = criteria.map((criteria, index) => `
        <div class="criteria-with-deadline">
            <div class="criteria-checkbox-with-date" data-index="${index}">
                <input type="checkbox" id="criteria-${index}">
                <span>${criteria}</span>
                <input type="date" id="deadline-${index}" class="date-input" data-index="${index}">
            </div>
        </div>
    `).join('');

    // Remove any existing listeners to prevent duplication
    const existingClickHandler = criteriaDiv._clickHandler;
    const existingChangeHandler = criteriaDiv._changeHandler;
    if (existingClickHandler) criteriaDiv.removeEventListener('click', existingClickHandler);
    if (existingChangeHandler) criteriaDiv.removeEventListener('change', existingChangeHandler);

    // Create handlers that capture the current criteria array
    const clickHandler = function(e) {
        const checkbox = e.target.closest('.criteria-checkbox-with-date');
        if (checkbox && !e.target.matches('input[type="date"]')) {
            const index = parseInt(checkbox.dataset.index);
            if (index >= 0 && index < criteria.length) {
                const criteriaName = criteria[index];
                toggleCriteriaWithDeadline(criteriaName, index);
            }
        }
    };

    const changeHandler = function(e) {
        if (e.target.matches('input[type="date"]')) {
            const index = parseInt(e.target.dataset.index);
            if (index >= 0 && index < criteria.length) {
                const criteriaName = criteria[index];
                updateCriteriaDeadline(criteriaName, index);
            }
        }
    };

    // Store handlers on element for cleanup and add them
    criteriaDiv._clickHandler = clickHandler;
    criteriaDiv._changeHandler = changeHandler;
    criteriaDiv.addEventListener('click', clickHandler);
    criteriaDiv.addEventListener('change', changeHandler);
    
    updateSelectedCriteriaCount();
    updateExamSummary();
}

function toggleCriteriaWithDeadline(criteria, index) {
    const checkbox = document.getElementById(`criteria-${index}`);
    const criteriaDiv = checkbox.parentElement;
    const deadlineInput = document.getElementById(`deadline-${index}`);
    
    if (appState.selectedCriteria.includes(criteria)) {
        // Remove criteria
        appState.selectedCriteria = appState.selectedCriteria.filter(c => c !== criteria);
        appState.selectedCriteriaWithDeadlines = appState.selectedCriteriaWithDeadlines.filter(c => c.criteria !== criteria);
        checkbox.checked = false;
        criteriaDiv.classList.remove('selected');
        deadlineInput.value = '';
    } else {
        // Add criteria
        appState.selectedCriteria.push(criteria);
        appState.selectedCriteriaWithDeadlines.push({
            criteria: criteria,
            deadline: deadlineInput.value || ''
        });
        checkbox.checked = true;
        criteriaDiv.classList.add('selected');
    }
    
    updateSelectedCriteriaCount();
    updateExamSummary();
}

function updateCriteriaDeadline(criteria, index) {
    const deadlineInput = document.getElementById(`deadline-${index}`);
    const deadlineValue = deadlineInput.value;
    
    // Update the deadline in selectedCriteriaWithDeadlines
    const criteriaItem = appState.selectedCriteriaWithDeadlines.find(c => c.criteria === criteria);
    if (criteriaItem) {
        criteriaItem.deadline = deadlineValue;
        updateExamSummary();
    }
}

function updateSelectedCriteriaCount() {
    document.getElementById('selected-criteria-count').textContent = appState.selectedCriteria.length;
}

function updateExamSummary() {
    const examName = document.getElementById('exam-name').value;
    const schoolIndex = document.getElementById('exam-school').value;
    const semester = document.getElementById('exam-semester').value;
    const classIndex = document.getElementById('exam-class').value;
    const grade = document.getElementById('exam-grade').value;
    
    const summaryDiv = document.getElementById('exam-summary');
    const summaryContent = document.getElementById('exam-summary-content');
    
    if (examName && schoolIndex !== '' && semester && classIndex !== '' && grade && appState.selectedCriteriaWithDeadlines.length > 0) {
        const school = appState.schools[parseInt(schoolIndex)];
        const classItem = school.classes[parseInt(classIndex)];
        
        const criteriaList = appState.selectedCriteriaWithDeadlines.map(c => 
            `<li>${c.criteria} ${c.deadline ? `(Son Teslim: ${c.deadline})` : ''}</li>`
        ).join('');
        
        summaryDiv.classList.remove('hidden');
        summaryContent.innerHTML = `
            <p><strong>Sınav Adı:</strong> ${examName}</p>
            <p><strong>Okul:</strong> ${school.name}</p>
            <p><strong>Dönem:</strong> ${semester}. DÖNEM</p>
            <p><strong>Sınıf:</strong> ${classItem.name}</p>
            <p><strong>Seviye:</strong> ${grade}. Sınıf</p>
            <p><strong>Seçilen Kriterler (${appState.selectedCriteriaWithDeadlines.length}):</strong></p>
            <ul>${criteriaList}</ul>
        `;
    } else {
        summaryDiv.classList.add('hidden');
    }
}

function createExam() {
    const examName = document.getElementById('exam-name').value.trim();
    const schoolIndex = document.getElementById('exam-school').value;
    const semester = document.getElementById('exam-semester').value;
    const classIndex = document.getElementById('exam-class').value;
    const grade = document.getElementById('exam-grade').value;
    
    if (examName && schoolIndex !== '' && semester && classIndex !== '' && grade && appState.selectedCriteriaWithDeadlines.length > 0) {
        const school = appState.schools[parseInt(schoolIndex)];
        const classItem = school.classes[parseInt(classIndex)];
        
        // Aynı sınıf ve dönemde aynı isimde sınav kontrolü
        const existingExam = appState.exams.find(exam => 
            exam.name.toLowerCase() === examName.toLowerCase() &&
            exam.school === school.name &&
            exam.class === classItem.name &&
            exam.semester === semester
        );
        
        if (existingExam) {
            alert(`UYARI: "${examName}" adında ${school.name} ${classItem.name} sınıfında ${semester}. dönem için zaten bir sınav mevcut!\n\nMevcut sınav: ${existingExam.name}\nOluşturulma: ${existingExam.createdAt}\n\nLütfen farklı bir sınav adı seçin veya mevcut sınavı düzenleyin.`);
            return;
        }
        
        const newExam = {
            id: Date.now(),
            name: examName,
            school: school.name,
            schoolIndex: parseInt(schoolIndex),
            semester: semester,
            class: classItem.name,
            classIndex: parseInt(classIndex),
            grade: grade,
            criteriaWithDeadlines: [...appState.selectedCriteriaWithDeadlines],
            students: [...(classItem.students || [])],
            scores: {},
            createdAt: new Date().toLocaleDateString('tr-TR')
        };
        
        // Initialize scores for all students
        newExam.students.forEach(student => {
            newExam.scores[student.id] = {};
            newExam.criteriaWithDeadlines.forEach(criteria => {
                newExam.scores[student.id][criteria.criteria] = null; // null = not scored yet
            });
        });
        
        appState.exams.push(newExam);
        
        // Formu temizle
        document.getElementById('exam-name').value = '';
        document.getElementById('exam-school').value = '';
        document.getElementById('exam-semester').value = '';
        document.getElementById('exam-class').value = '';
        document.getElementById('exam-grade').value = '';
        document.getElementById('exam-class').disabled = true;
        document.getElementById('criteria-selection-section').classList.add('hidden');
        document.getElementById('exam-summary').classList.add('hidden');
        appState.selectedCriteria = [];
        appState.selectedCriteriaWithDeadlines = [];
        
        updateExamsList();
        saveAppState();
        alert('Sınav başarıyla oluşturuldu!');
    } else {
        alert('Lütfen tüm alanları doldurun, dönem seçin ve en az bir kriter seçin.');
    }
}

function updateExamsList() {
    const examsListContainer = document.getElementById('exams-list-container');
    const examsList = document.getElementById('exams-list');
    const examsCount = document.getElementById('exams-count');
    
    examsCount.textContent = appState.exams.length;
    
    if (appState.exams.length === 0) {
        examsListContainer.classList.add('hidden');
        return;
    }
    
    examsListContainer.classList.remove('hidden');
    examsList.innerHTML = appState.exams.map(exam => `
        <div class="list-item">
            <div style="display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <strong>${exam.name}</strong><br/>
                    <small>${exam.school} - ${exam.class} (${exam.grade}. Sınıf) - ${exam.semester}. DÖNEM - ${exam.criteriaWithDeadlines.length} kriter</small><br/>
                    <small style="color: #666;">Oluşturulma: ${exam.createdAt}</small>
                </div>
            </div>
        </div>
    `).join('');
}

function updateMyExamsList() {
    const examsList = document.getElementById('my-exams-list');
    const examsCount = document.getElementById('my-exams-count');
    
    examsCount.textContent = appState.exams.length;
    
    if (appState.exams.length === 0) {
        examsList.innerHTML = '<div class="list-item" style="font-style: italic; color: #666;">Henüz sınav oluşturulmamış.</div>';
        return;
    }
    
    // Sınavları ters sırada göster (en yeni üstte)
    const sortedExams = [...appState.exams].reverse();
    
    examsList.innerHTML = sortedExams.map(exam => `
        <div class="list-item">
            <div style="display: flex; justify-content: space-between; align-items: center;">
                <div style="cursor: pointer; flex: 1;" onclick="openExamScoring(${exam.id})">
                    <strong>${exam.class} ${exam.semester}. DÖNEM ${exam.name}</strong><br/>
                    <small>${exam.school} - ${exam.grade}. Sınıf - ${exam.criteriaWithDeadlines.length} kriter - ${exam.students.length} öğrenci</small><br/>
                    <small style="color: #666;">Oluşturulma: ${exam.createdAt}</small>
                </div>
                <div style="display: flex; gap: 10px; align-items: center;">
                    <button class="small-button delete-button" onclick="deleteExam(${exam.id})" style="background: #dc3545; color: white; padding: 8px 12px;">Sil</button>
                    <div style="color: #667eea; cursor: pointer;" onclick="openExamScoring(${exam.id})">
                        <span style="font-size: 24px;">▶</span>
                    </div>
                </div>
            </div>
        </div>
    `).join('');
}

function updateReportExamSelect() {
    const select = document.getElementById('report-exam-select');
    select.innerHTML = '<option value="">Rapor alınacak sınavı seçiniz...</option>' +
        appState.exams.map((exam, index) => 
            `<option value="${index}">${exam.class} ${exam.semester}. DÖNEM ${exam.name} - ${exam.school}</option>`
        ).join('');
}

function openExamScoring(examId) {
    const exam = appState.exams.find(e => e.id === examId);
    if (!exam) return;
    
    appState.currentExam = exam;
    document.getElementById('scoring-exam-title').textContent = 
        `${exam.class} ${exam.semester}. DÖNEM ${exam.name} - Puanlama`;
    
    createScoringTable(exam);
    navigateTo('sinav-puanlama');
}

function createScoringTable(exam) {
    const container = document.getElementById('scoring-table-container');
    
    if (exam.students.length === 0) {
        container.innerHTML = '<p style="color: white; text-align: center;">Bu sınıfta öğrenci bulunmuyor.</p>';
        return;
    }
    
    const headerCells = exam.criteriaWithDeadlines.map(c => 
        `<th style="min-width: 120px;">
            ${c.criteria}<br/>
            <small>(${c.deadline || 'Tarih yok'})<br/>(20 puan)</small>
        </th>`
    ).join('');
    
    const studentRows = exam.students.map(student => {
        const criteriaCells = exam.criteriaWithDeadlines.map((criteria, index) => {
            const currentScore = exam.scores[student.id][criteria.criteria];
            return `
                <td>
                    <div class="score-buttons">
                        <button class="score-btn g ${currentScore === 10 ? 'selected' : ''}" 
                                onclick="setStudentScore('${student.id}', ${index}, 10)">G</button>
                        <button class="score-btn iyi ${currentScore === 15 ? 'selected' : ''}" 
                                onclick="setStudentScore('${student.id}', ${index}, 15)">İYİ</button>
                        <button class="score-btn ci ${currentScore === 20 ? 'selected' : ''}" 
                                onclick="setStudentScore('${student.id}', ${index}, 20)">Çİ</button>
                    </div>
                </td>
            `;
        }).join('');
        
        const totalScore = Object.values(exam.scores[student.id]).reduce((sum, score) => {
            return sum + (score || 0);
        }, 0);
        
        return `
            <tr>
                <td class="student-number">${student.number}</td>
                <td class="student-name">${student.name}</td>
                ${criteriaCells}
                <td class="total-score">${totalScore}</td>
            </tr>
        `;
    }).join('');
    
    container.innerHTML = `
        <table class="scoring-table">
            <thead>
                <tr>
                    <th>OKUL NO</th>
                    <th>AD SOYAD</th>
                    ${headerCells}
                    <th>TOPLAM</th>
                </tr>
            </thead>
            <tbody>
                ${studentRows}
            </tbody>
        </table>
    `;
}

function setStudentScore(studentId, criteriaIndex, score) {
    if (!appState.currentExam) return;
    
    const criteria = appState.currentExam.criteriaWithDeadlines[criteriaIndex].criteria;
    
    // Update score in current exam
    appState.currentExam.scores[studentId][criteria] = score;
    
    // Update score in stored exams
    const examIndex = appState.exams.findIndex(e => e.id === appState.currentExam.id);
    if (examIndex !== -1) {
        appState.exams[examIndex].scores[studentId][criteria] = score;
    }
    
    // Recreate the table to show updated scores
    createScoringTable(appState.currentExam);
    saveAppState();
}

function deleteExam(examId) {
    if (confirm('Bu sınavı silmek istediğinizden emin misiniz?\n\nDikkat: Bu işlem geri alınamaz ve tüm puanlama verileri silinir!')) {
        const examIndex = appState.exams.findIndex(exam => exam.id === examId);
        if (examIndex !== -1) {
            const deletedExam = appState.exams[examIndex];
            appState.exams.splice(examIndex, 1);
            saveAppState();
            updateMyExamsList();
            updateReportExamSelect();
            alert(`"${deletedExam.name}" sınavı başarıyla silindi.`);
        }
    }
}

function saveExamScores() {
    saveAppState();
    alert('Puanlar başarıyla kaydedildi!');
}

// Date formatting helper for reports
function formatDateForReport(dateString) {
    if (!dateString) return '../..';
    
    // Handle YYYY-MM-DD format
    const match = dateString.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
        const [, year, month, day] = match;
        return `${day}/${month}/${year}`;
    }
    
    // If not in expected format, return as is
    return dateString;
}

// A4 Portrait Layout Computation Engine with True Fit-to-Page Scaling
function computeLayout(exam) {
    // Validate exam data first
    if (!exam || !exam.students || !exam.criteriaWithDeadlines) {
        console.error('Invalid exam data in computeLayout');
        return null;
    }
    
    // A4 Portrait dimensions in millimeters
    const pageWidth = 210;  // mm
    const pageHeight = 297; // mm
    const marginTop = 10;    // mm = 1cm
    const marginBottom = 6; // mm
    const marginLeft = 10;   // mm = 1cm  
    const marginRight = 5;  // mm
    
    const availableWidth = pageWidth - marginLeft - marginRight;  // 200mm
    const availableHeight = pageHeight - marginTop - marginBottom; // 285mm
    
    const studentCount = exam.students.length;
    const criteriaCount = exam.criteriaWithDeadlines.length;
    
    // Base dimensions (before scaling)
    const baseTitleHeight = 8;   // mm
    const baseLegendHeight = 5;  // mm 
    const baseHeaderHeight = 10; // mm for 2-row header
    const baseRowHeight = Math.max(4, 8 - Math.floor(studentCount / 10));     // Dinamik satır yüksekliği
    
    const baseContentHeight = availableHeight - baseTitleHeight - baseLegendHeight - baseHeaderHeight;
    
    // Preferred column widths in mm - will scale proportionally if needed
    const preferredNumberColWidth = 10;   // OKUL NO = 1cm
    const preferredTotalColWidth = 15;    // TOPLAM = 1.5cm  
    const preferredNameColWidth = 36.5;   // AD SOYAD = 3.65cm
    const preferredCriteriaColWidth = 20; // KRİTERLER = 2cm each
    
    // Validate parameters
    if (studentCount <= 0 || criteriaCount <= 0) {
        console.warn('Invalid exam data: studentCount=', studentCount, 'criteriaCount=', criteriaCount);
    }
    
    // Calculate required dimensions with preferred measurements
    const requiredTableWidth = preferredNumberColWidth + preferredNameColWidth + (criteriaCount * preferredCriteriaColWidth) + preferredTotalColWidth;
    const requiredTableHeight = studentCount * baseRowHeight;
    
    // Smart scaling: use preferred measurements if they fit, otherwise scale proportionally
    const widthScale = requiredTableWidth <= availableWidth ? 1.0 : availableWidth / requiredTableWidth;
    const heightScale = requiredTableHeight <= baseContentHeight ? 1.0 : baseContentHeight / requiredTableHeight;
    const globalScale = Math.min(widthScale, heightScale, 1.0);
    
    // Apply intelligent scaling - preserve user ratios
    const titleHeight = baseTitleHeight * Math.min(globalScale, 1.0);
    const legendHeight = baseLegendHeight * Math.min(globalScale, 1.0);
    const headerHeight = baseHeaderHeight * Math.min(globalScale, 1.0);
    const rowHeight = baseRowHeight * Math.min(globalScale, 1.0);
    
    const numberColWidth = preferredNumberColWidth * widthScale;     // Maintains 1cm ratio
    const nameColWidth = preferredNameColWidth * widthScale;         // Maintains 3.65cm ratio  
    const criteriaColWidth = preferredCriteriaColWidth * widthScale; // Maintains 2cm ratio each
    const totalColWidth = preferredTotalColWidth * widthScale;       // Maintains 1.5cm ratio
    
    const contentHeight = baseContentHeight * Math.min(globalScale, 1.0);
    
    // Smart font sizing - scale only if needed to fit
    const baseFontSize = 8 * Math.min(globalScale, 1.0); // pt
    const titleFontSize = 11 * Math.min(globalScale, 1.0); // pt  
    const headerFontSize = 7 * Math.min(globalScale, 1.0); // pt
    
    // Smart cell padding
    const cellPadding = 1.5 * Math.min(globalScale, 1.0); // mm
    
    console.log('Layout computation:', {
        studentCount,
        criteriaCount,
        globalScale: globalScale.toFixed(3),
        requiredWidth: requiredTableWidth.toFixed(1) + 'mm',
        availableWidth: availableWidth.toFixed(1) + 'mm',
        requiredHeight: requiredTableHeight.toFixed(1) + 'mm', 
        availableHeight: baseContentHeight.toFixed(1) + 'mm',
        widthScale: widthScale.toFixed(3),
        heightScale: heightScale.toFixed(3),
        finalTableHeight: (requiredTableHeight * globalScale).toFixed(1) + 'mm'
    });
    
    return {
        pageWidth,
        pageHeight,
        marginTop,
        marginBottom, 
        marginLeft,
        marginRight,
        availableWidth,
        availableHeight,
        contentHeight,
        titleHeight,
        legendHeight,
        headerHeight,
        rowHeight,
        numberColWidth,
        nameColWidth,
        criteriaColWidth,
        totalColWidth,
        baseFontSize,
        titleFontSize,
        headerFontSize,
        cellPadding,
        studentCount,
        criteriaCount,
        globalScale,
        requiredTableWidth,
        fitsInOnePage: globalScale >= 0.5 // Legibility threshold
    };
}

// Build Report HTML with Fixed Table Geometry
function buildReportHTML(exam, isForExport = false) {
    const layout = computeLayout(exam);
    const currentYear = new Date().getFullYear();
    const nextYear = currentYear + 1;
    
    // Create colgroup for fixed column widths
    const colgroup = `
        <colgroup>
            <col style="width: ${layout.numberColWidth}mm;">
            <col style="width: ${layout.nameColWidth}mm;">
            ${exam.criteriaWithDeadlines.map(() => 
                `<col style="width: ${layout.criteriaColWidth}mm;">`
            ).join('')}
            <col style="width: ${layout.totalColWidth}mm;">
        </colgroup>
    `;
    
    // Header cells with criteria and deadlines - strict constraints
    const headerCells = exam.criteriaWithDeadlines.map(c => {
        // Always show full criteria name - NO TRUNCATION
        const displayCriteria = c.criteria;
        
        return `<th class="criteria-header" style="
            font-size: ${Math.max(6, layout.headerFontSize)}pt; 
            padding: ${layout.cellPadding}mm; 
            line-height: 1.1; 
            vertical-align: middle; 
            height: ${layout.headerHeight / 2}mm;
            width: ${layout.criteriaColWidth}mm;
            word-wrap: break-word;
            overflow: visible;
            border: 1px solid #000;
            background-color: #f0f0f0;
            box-sizing: border-box;
        ">
            <div style="font-weight: bold; margin-bottom: 2px;">${displayCriteria}</div>
            <div style="font-size: 9pt; color: #FF0000; font-family: Arial;">${c.deadline ? formatDateForReport(c.deadline) : '../..'}</div>
        </th>`;
    }).join('');
    
    // Scoring header cells (G, İYİ, Çİ) - fixed height
    const scoringCells = exam.criteriaWithDeadlines.map(() => 
        `<th class="scoring-header" style="
            font-size: ${layout.headerFontSize - 0.5}pt; 
            padding: ${layout.cellPadding}mm; 
            line-height: 1.0; 
            vertical-align: middle;
            height: ${layout.headerHeight / 2}mm;
            width: ${layout.criteriaColWidth}mm;
            white-space: nowrap;
            overflow: hidden;
            box-sizing: border-box;
        ">
            <div style="display: flex; justify-content: center; font-weight: normal; font-size: 6.5pt; font-family: Arial; letter-spacing: 0;">
                <span>G</span><span>&nbsp;&nbsp;&nbsp;İYİ&nbsp;&nbsp;&nbsp;</span><span>Çİ</span>
            </div>
        </th>`
    ).join('');
    
    // Student rows with scores - strictly constrained geometry
    const studentRows = exam.students.map(student => {
        const criteriaCells = exam.criteriaWithDeadlines.map(criteria => {
            const score = exam.scores[student.id][criteria.criteria];
            const gMark = score === 10 ? '●' : '○';
            const iyiMark = score === 15 ? '●' : '○';
            const ciMark = score === 20 ? '●' : '○';
            
            // Renklendirme: sadece seçilen puan kırmızı olsun
            const gColor = score === 10 ? 'color: red;' : '';
            const iyiColor = score === 15 ? 'color: red;' : '';
            const ciColor = score === 20 ? 'color: red;' : '';
            
            return `
                <td class="score-cell" style="
                    font-size: ${layout.baseFontSize}pt; 
                    padding: ${layout.cellPadding}mm; 
                    text-align: center; 
                    vertical-align: middle; 
                    white-space: nowrap;
                    height: ${layout.rowHeight}mm;
                    width: ${layout.criteriaColWidth}mm;
                    overflow: hidden;
                    box-sizing: border-box;
                    border: 1px solid #000;
                ">
                    <div style="display: flex; justify-content: center; line-height: 1; font-size: 9pt; font-family: Arial; letter-spacing: 0;">
                        <span style="${gColor}">${gMark}</span><span style="${iyiColor}">&nbsp;&nbsp;&nbsp;${iyiMark}&nbsp;&nbsp;&nbsp;</span><span style="${ciColor}">${ciMark}</span>
                    </div>
                </td>
            `;
        }).join('');
        
        const totalScore = Object.values(exam.scores[student.id]).reduce((sum, score) => {
            return sum + (score || 0);
        }, 0);
        
        // Always show full student name - NO TRUNCATION
        const displayName = student.name;
        
        return `
            <tr style="height: ${layout.rowHeight}mm; max-height: ${layout.rowHeight}mm;">
                <td class="number-cell" style="
                    font-size: ${layout.baseFontSize}pt; 
                    padding: ${layout.cellPadding}mm; 
                    text-align: center; 
                    vertical-align: middle; 
                    font-weight: bold;
                    height: ${layout.rowHeight}mm;
                    width: ${layout.numberColWidth}mm;
                    white-space: nowrap;
                    overflow: hidden;
                    box-sizing: border-box;
                    border: 1px solid #000;
                ">${student.number}</td>
                <td class="name-cell" style="
                    font-size: ${layout.baseFontSize}pt; 
                    padding: ${layout.cellPadding}mm; 
                    text-align: left; 
                    vertical-align: middle; 
                    font-weight: bold; 
                    height: ${layout.rowHeight}mm;
                    width: ${layout.nameColWidth}mm;
                    overflow: hidden; 
                    text-overflow: ellipsis; 
                    white-space: nowrap;
                    box-sizing: border-box;
                    border: 1px solid #000;
                ">${displayName}</td>
                ${criteriaCells}
                <td class="total-cell" style="
                    font-size: ${layout.baseFontSize}pt; 
                    padding: ${layout.cellPadding}mm; 
                    text-align: center; 
                    vertical-align: middle; 
                    font-weight: bold; 
                    background-color: #f8f9fa;
                    height: ${layout.rowHeight}mm;
                    width: ${layout.totalColWidth}mm;
                    white-space: nowrap;
                    overflow: hidden;
                    box-sizing: border-box;
                    border: 1px solid #000;
                ">${totalScore}</td>
            </tr>
        `;
    }).join('');
    
    // CSS styles for export and preview
    const commonStyles = `
        @page {
            size: A4 portrait;
            margin: 10mm 5mm 6mm 10mm;
        }
        * {
            box-sizing: border-box;
        }
        body {
            font-family: Arial, sans-serif;
            margin: 0;
            padding: 0;
            font-size: ${layout.baseFontSize}pt;
            line-height: 1.1;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }
        .report-container {
            width: ${layout.availableWidth}mm;
            height: ${layout.availableHeight}mm;
            overflow: hidden;
            ${!isForExport ? 'border: 1px solid #ccc; margin: 0; box-shadow: 0 4px 8px rgba(0,0,0,0.1); background: white;' : 'margin: 0; padding: 0;'}
        }
        table {
            width: 100%;
            table-layout: fixed;
            border-collapse: collapse;
            font-size: ${layout.baseFontSize}pt;
        }
        th, td {
            border: 0.5pt solid #000;
            overflow: hidden;
            word-wrap: break-word;
            text-overflow: ellipsis;
        }
        th {
            background-color: #e9ecef !important;
            font-weight: bold;
        }
        .total-cell {
            background-color: #f8f9fa !important;
            font-weight: bold;
        }
        ${!layout.fitsInOnePage ? `
        .scale-warning {
            color: red;
            font-size: ${layout.baseFontSize + 1}pt;
            text-align: center;
            margin: 5px 0;
            font-weight: bold;
        }
        ` : ''}
    `;
    
    // Scale warning if content is too small
    const scaleWarning = !layout.fitsInOnePage ? 
        `<div class="scale-warning">⚠️ İçerik çok küçük (ölçek: ${(layout.globalScale * 100).toFixed(0)}%) - Okunabilirlik sınırında</div>` : '';
    
    const tableContent = `
        ${isForExport || !isForExport ? `<style>${commonStyles}</style>` : ''}
        ${scaleWarning}
        <div class="report-container">
            <div class="report-title" style="font-size: ${layout.titleFontSize}pt; font-weight: bold; text-align: center; margin-bottom: 2mm; line-height: 1.1; height: ${layout.titleHeight}mm; display: flex; align-items: center; justify-content: center;">
                ${currentYear} – ${nextYear} EĞİTİM ÖĞRETİM YILI ${exam.school} ${exam.class} SINIFI MÜZİK DERSİ ${exam.semester}. DÖNEM ${exam.name}
            </div>
            
            <table>
                ${colgroup}
                <thead>
                    <tr style="height: ${layout.headerHeight / 2}mm;">
                        <th rowspan="2" style="
                            font-size: ${Math.max(6, layout.headerFontSize)}pt; 
                            padding: ${layout.cellPadding}mm; 
                            text-align: center; 
                            vertical-align: middle; 
                            font-weight: bold;
                            width: ${layout.numberColWidth}mm;
                            border: 1px solid #000;
                            background-color: #f0f0f0;
                            box-sizing: border-box;
                        ">OKUL<br/>NO</th>
                        <th rowspan="2" style="
                            font-size: ${Math.max(6, layout.headerFontSize)}pt; 
                            padding: ${layout.cellPadding}mm; 
                            text-align: center; 
                            vertical-align: middle; 
                            font-weight: bold;
                            width: ${layout.nameColWidth}mm;
                            border: 1px solid #000;
                            background-color: #f0f0f0;
                            box-sizing: border-box;
                        ">AD SOYAD</th>
                        ${headerCells}
                        <th rowspan="2" style="
                            font-size: ${Math.max(6, layout.headerFontSize)}pt; 
                            padding: ${layout.cellPadding}mm; 
                            text-align: center; 
                            vertical-align: middle; 
                            font-weight: bold;
                            width: ${layout.totalColWidth}mm;
                            border: 1px solid #000;
                            background-color: #f0f0f0;
                            box-sizing: border-box;
                        ">TOPLAM</th>
                    </tr>
                    <tr style="height: ${layout.headerHeight / 2}mm;">
                        ${scoringCells}
                    </tr>
                </thead>
                <tbody>
                    ${studentRows}
                </tbody>
            </table>
            
            <div class="score-legend" style="font-size: ${layout.baseFontSize}pt; font-weight: bold; text-align: center; margin-top: 1mm; height: ${layout.legendHeight}mm; display: flex; align-items: center; justify-content: center;">
                G: 10 PUAN &nbsp;&nbsp; İYİ: 15 PUAN &nbsp;&nbsp; Çİ: 20 PUAN
            </div>
        </div>
    `;
    
    return {
        content: tableContent,
        layout: layout
    };
}

function updateReportPreview() {
    const examIndex = document.getElementById('report-exam-select').value;
    const previewDiv = document.getElementById('report-preview');
    const contentDiv = document.getElementById('report-content');
    
    if (examIndex === '') {
        previewDiv.classList.add('hidden');
        return;
    }
    
    const exam = appState.exams[parseInt(examIndex)];
    if (!exam) return;
    
    // Use the new layout system for consistent preview
    const reportData = buildReportHTML(exam, false);
    contentDiv.innerHTML = reportData.content;
    
    previewDiv.classList.remove('hidden');
}

async function exportToWord() {
    const examIndex = document.getElementById('report-exam-select').value;
    if (examIndex === '') {
        alert('Lütfen önce bir sınav seçin.');
        return;
    }
    
    const exam = appState.exams[parseInt(examIndex)];
    if (!exam) {
        alert('Seçilen sınav bulunamadı.');
        return;
    }
    
    console.log('exportToWord başlatıldı - YENİ SİSTEM');
    console.log('Exam verisi:', exam.name, exam.class);
    
    const fileName = `${exam.class}_${exam.semester}_DONEM_${exam.name}_SINAV_RAPORU`;
    
    try {
        // Use the new layout system for export
        const reportData = buildReportHTML(exam, true);
        
        // Create complete HTML document with proper A4 styling
        const htmlContent = `
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>${exam.class} ${exam.semester}. DÖNEM ${exam.name}</title>
    <style>
        @page {
            size: A4 portrait;
            margin: 8mm 6mm;
        }
        * {
            box-sizing: border-box;
        }
        body {
            font-family: Arial, sans-serif;
            margin: 0;
            padding: 0;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }
        table {
            border-collapse: collapse;
            table-layout: fixed;
        }
        th, td {
            border: 0.5pt solid #000;
            overflow: hidden;
            word-wrap: break-word;
        }
        th {
            background-color: #e9ecef !important;
            font-weight: bold;
        }
        .total-cell {
            background-color: #f8f9fa !important;
        }
    </style>
</head>
<body>
    ${reportData.content}
</body>
</html>`;
        
        // Use improved html-docx.js with better mobile handling
        if (typeof htmlDocx !== 'undefined') {
            try {
                const converted = htmlDocx.asBlob(htmlContent, {
                    orientation: 'portrait',
                    margins: { top: 800, left: 600, bottom: 800, right: 600 }
                });
                // Use improved mobile-compatible download
                downloadImprovedDocxFile(converted, fileName + '.docx');
                return;
            } catch (docxError) {
                console.log('Improved DOCX generation failed, using fallback:', docxError);
            }
        }
        
        // Fallback to .doc format
        const docFileName = fileName + '.doc';
        downloadWordFile(htmlContent, docFileName);
        
    } catch (error) {
        console.error('Export error:', error);
        alert('Rapor oluşturulurken hata oluştu: ' + error.message);
    }
}

// Cordova/mobil cihaz için dosya indirme fonksiyonu
function downloadWordFileCordova(content, fileName) {
    console.log('Cordova dosya indirme başlatılıyor:', fileName);
    
    try {
        // Dosya yolunu belirle (Downloads klasörü)
        const targetDir = window.cordova.file.externalDataDirectory || window.cordova.file.dataDirectory;
        const mimeType = fileName.endsWith('.docx') ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/msword';
        
        console.log('Target directory:', targetDir);
        
        // Dosya sistemine eriş
        window.resolveLocalFileSystemURL(targetDir, function(dirEntry) {
            console.log('Dizin bulundu:', dirEntry.fullPath);
            
            // Dosya oluştur
            dirEntry.getFile(fileName, { create: true, exclusive: false }, function(fileEntry) {
                console.log('Dosya oluşturuldu:', fileEntry.fullPath);
                
                // Dosyaya yaz
                fileEntry.createWriter(function(fileWriter) {
                    fileWriter.onwriteend = function() {
                        console.log('Dosya yazma tamamlandı');
                        
                        // Dosyayı aç
                        if (window.cordova.plugins && window.cordova.plugins.fileOpener2) {
                            window.cordova.plugins.fileOpener2.open(
                                fileEntry.nativeURL,
                                mimeType,
                                {
                                    error: function(error) {
                                        console.log('Dosya açma hatası:', error);
                                        alert('Dosya kaydedildi: ' + fileName + '\n\nDosya yolu: ' + fileEntry.fullPath + '\n\nDosya yöneticisinden açabilirsiniz.');
                                    },
                                    success: function() {
                                        console.log('Dosya başarıyla açıldı');
                                        alert('✅ Word dosyası başarıyla indirildi ve açıldı!\n\nDosya: ' + fileName);
                                    }
                                }
                            );
                        } else {
                            console.log('FileOpener2 plugin bulunamadı');
                            alert('✅ Word dosyası başarıyla indirildi!\n\nDosya: ' + fileName + '\n\nDosya yöneticisinden açabilirsiniz.');
                        }
                    };
                    
                    fileWriter.onerror = function(error) {
                        console.error('Dosya yazma hatası:', error);
                        alert('Dosya yazma hatası: ' + error.message);
                    };
                    
                    // Blob oluştur ve yaz
                    const blob = new Blob([content], { type: mimeType });
                    fileWriter.write(blob);
                    
                }, function(error) {
                    console.error('FileWriter oluşturma hatası:', error);
                    alert('Dosya yazıcı oluşturma hatası: ' + error.message);
                });
                
            }, function(error) {
                console.error('Dosya oluşturma hatası:', error);
                alert('Dosya oluşturma hatası: ' + error.message);
            });
            
        }, function(error) {
            console.error('Dizin erişim hatası:', error);
            alert('Dosya sistemi erişim hatası: ' + error.message + '\n\nUygulama izinlerini kontrol edin.');
        });
        
    } catch (error) {
        console.error('Cordova dosya indirme hatası:', error);
        alert('Mobil dosya indirme hatası: ' + error.message);
    }
}

// Improved DOCX download with proper Cordova plugin integration
function downloadImprovedDocxFile(docxBlob, fileName) {
    try {
        console.log('Improved DOCX download starting:', fileName);
        
        // Check if we're in Cordova environment
        if (typeof window.cordova !== 'undefined' && window.cordova.file) {
            console.log('Using Cordova file system for mobile download');
            saveAndOpenDocxMobile(docxBlob, fileName);
            return;
        }
        
        // Web browser download
        downloadDocxWeb(docxBlob, fileName);
        
    } catch (error) {
        console.error('Improved DOCX download error:', error);
        alert('İndirme hatası: ' + error.message);
    }
}

// Cordova mobile file handling using plugins
function saveAndOpenDocxMobile(docxBlob, fileName) {
    console.log('Starting mobile file save and open:', fileName);
    
    // Use external data directory for better accessibility
    const targetDir = window.cordova.file.externalDataDirectory || window.cordova.file.dataDirectory;
    const mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    
    window.resolveLocalFileSystemURL(targetDir, function(dirEntry) {
        console.log('Directory resolved:', dirEntry.fullPath);
        
        dirEntry.getFile(fileName, { create: true, exclusive: false }, function(fileEntry) {
            console.log('File entry created:', fileEntry.fullPath);
            
            fileEntry.createWriter(function(fileWriter) {
                fileWriter.onwriteend = function() {
                    console.log('File write completed successfully');
                    
                    // Open file using file-opener2 plugin
                    if (window.cordova.plugins && window.cordova.plugins.fileOpener2) {
                        window.cordova.plugins.fileOpener2.open(
                            fileEntry.toURL(),
                            mimeType,
                            {
                                error: function(error) {
                                    console.log('File open error:', error);
                                    alert('✅ DOCX dosyası başarıyla kaydedildi!\n\nDosya: ' + fileName + '\n\nDosya yöneticisinden açabilirsiniz.');
                                },
                                success: function() {
                                    console.log('File opened successfully');
                                    alert('✅ DOCX dosyası başarıyla indirildi ve açıldı!\n\nDosya: ' + fileName);
                                }
                            }
                        );
                    } else {
                        console.log('FileOpener2 plugin not available');
                        alert('✅ DOCX dosyası başarıyla kaydedildi!\n\nDosya: ' + fileName + '\n\nDosya yolu: ' + fileEntry.fullPath);
                    }
                };
                
                fileWriter.onerror = function(error) {
                    console.error('File write error:', error);
                    alert('Dosya yazma hatası: ' + error.message);
                };
                
                // Write the DOCX blob
                fileWriter.write(docxBlob);
                
            }, function(error) {
                console.error('FileWriter creation error:', error);
                alert('Dosya yazıcı oluşturma hatası: ' + error.message);
            });
            
        }, function(error) {
            console.error('File creation error:', error);
            alert('Dosya oluşturma hatası: ' + error.message);
        });
        
    }, function(error) {
        console.error('Directory access error:', error);
        alert('Dosya sistemi erişim hatası: ' + error.message);
    });
}

// Web browser DOCX download
function downloadDocxWeb(docxBlob, fileName) {
    try {
        console.log('Web DOCX download:', fileName);
        
        const url = window.URL.createObjectURL(docxBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.style.display = 'none';
        
        document.body.appendChild(a);
        a.click();
        
        setTimeout(() => {
            try {
                document.body.removeChild(a);
                window.URL.revokeObjectURL(url);
                console.log('Web download completed and cleaned up');
            } catch (cleanupError) {
                console.warn('Cleanup error:', cleanupError);
            }
        }, 1000);
        
        setTimeout(() => {
            alert('✅ DOCX dosyası başarıyla indirildi!');
        }, 500);
        
    } catch (error) {
        console.error('Web download error:', error);
        alert('Web indirme hatası: ' + error.message);
    }
}

// Legacy DOCX blob download function (kept for compatibility)
function downloadDocxFile(docxBlob, fileName) {
    try {
        console.log('DOCX dosyası indiriliyor:', fileName);
        console.log('Cordova mevcut mu?', typeof window.cordova !== 'undefined');
        
        // Cordova ortamında (mobil cihaz) dosya sistemini kullan
        if (typeof window.cordova !== 'undefined' && window.cordova.file) {
            downloadDocxFileCordova(docxBlob, fileName);
            return;
        }
        
        // Web tarayıcısında normal download
        // Blob URL oluştur
        const url = window.URL.createObjectURL(docxBlob);
        
        // İndirme elementi oluştur
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.style.display = 'none';
        
        // DOM'a ekle, tıkla ve temizle
        document.body.appendChild(a);
        a.click();
        
        // Kısa bir süre sonra temizle
        setTimeout(() => {
            try {
                document.body.removeChild(a);
                window.URL.revokeObjectURL(url);
                console.log('DOCX indirme tamamlandı ve kaynaklar temizlendi');
            } catch (cleanupError) {
                console.warn('Temizleme hatası:', cleanupError);
            }
        }, 1000);
        
        // Kullanıcıya başarı mesajı göster
        setTimeout(() => {
            alert('Word belgesi başarıyla indirildi! Bu dosya Word uygulamasında açılabilir.');
        }, 500);
        
    } catch (error) {
        console.error('DOCX indirme hatası:', error);
        alert('İndirme başarısız: ' + error.message + '. Lütfen tarayıcınızı güncelleyin veya farklı bir tarayıcı deneyin.');
    }
}

// HTML içerik indirme fonksiyonu (.doc formatında)
function downloadWordFile(content, fileName) {
    try {
        console.log('Word dosyası indiriliyor:', fileName);
        console.log('Content length:', content.length);
        console.log('Cordova mevcut mu?', typeof window.cordova !== 'undefined');
        
        // Cordova ortamında (mobil cihaz) dosya sistemini kullan
        if (typeof window.cordova !== 'undefined' && window.cordova.file) {
            downloadWordFileCordova(content, fileName);
            return;
        }
        
        // Web tarayıcısında normal download
        console.log('Browser checks:', {
            hasBlob: typeof Blob !== 'undefined',
            hasCreateObjectURL: typeof window.URL.createObjectURL !== 'undefined',
            hasClick: 'click' in document.createElement('a')
        });
        
        // HTML için uygun MIME tipi (.doc uzantısı ile uyumlu)
        const mimeType = 'application/msword';
        const blob = new Blob([content], { type: mimeType });
        console.log('Blob oluşturuldu, boyut:', blob.size);
        
        // Blob URL oluştur
        const url = window.URL.createObjectURL(blob);
        console.log('Blob URL oluşturuldu:', url.substring(0, 50) + '...');
        
        // İndirme elementi oluştur
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.style.display = 'none';
        
        // DOM'a ekle, tıkla ve temizle
        document.body.appendChild(a);
        console.log('Link element DOM\'a eklendi, tıklama başlatılıyor...');
        a.click();
        console.log('Tıklama tamamlandı');
        
        // Kısa bir süre sonra temizle
        setTimeout(() => {
            try {
                document.body.removeChild(a);
                window.URL.revokeObjectURL(url);
                console.log('HTML dosya indirme tamamlandı ve kaynaklar temizlendi');
            } catch (cleanupError) {
                console.warn('Temizleme hatası:', cleanupError);
            }
        }, 1000);
        
    } catch (error) {
        console.error('HTML indirme hatası:', error);
        
        // Alternatif indirme yöntemi dene
        try {
            console.log('Alternatif indirme yöntemi deneniyor...');
            const dataUrl = 'data:application/msword;charset=utf-8,' + encodeURIComponent(content);
            const a = document.createElement('a');
            a.href = dataUrl;
            a.download = fileName;
            a.click();
            alert('Rapor dosyası alternatif yöntemle indirildi!');
        } catch (fallbackError) {
            console.error('Alternatif indirme de başarısız:', fallbackError);
            alert('İndirme başarısız: ' + error.message + '. Lütfen tarayıcınızı güncelleyin veya farklı bir tarayıcı deneyin.');
        }
    }
}

// Cordova/mobil cihaz için DOCX dosya indirme fonksiyonu
function downloadDocxFileCordova(docxBlob, fileName) {
    console.log('Cordova DOCX dosya indirme başlatılıyor:', fileName);
    
    try {
        // Dosya yolunu belirle
        const targetDir = window.cordova.file.externalDataDirectory || window.cordova.file.dataDirectory;
        const mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        
        console.log('Target directory:', targetDir);
        
        // Dosya sistemine eriş
        window.resolveLocalFileSystemURL(targetDir, function(dirEntry) {
            console.log('Dizin bulundu:', dirEntry.fullPath);
            
            // Dosya oluştur
            dirEntry.getFile(fileName, { create: true, exclusive: false }, function(fileEntry) {
                console.log('DOCX dosyası oluşturuldu:', fileEntry.fullPath);
                
                // Dosyaya yaz
                fileEntry.createWriter(function(fileWriter) {
                    fileWriter.onwriteend = function() {
                        console.log('DOCX dosya yazma tamamlandı');
                        
                        // Dosyayı aç
                        if (window.cordova.plugins && window.cordova.plugins.fileOpener2) {
                            window.cordova.plugins.fileOpener2.open(
                                fileEntry.nativeURL,
                                mimeType,
                                {
                                    error: function(error) {
                                        console.log('DOCX dosya açma hatası:', error);
                                        alert('DOCX dosyası kaydedildi: ' + fileName + '\n\nDosya yolu: ' + fileEntry.fullPath + '\n\nDosya yöneticisinden açabilirsiniz.');
                                    },
                                    success: function() {
                                        console.log('DOCX dosyası başarıyla açıldı');
                                        alert('✅ DOCX raporu başarıyla indirildi ve açıldı!\n\nDosya: ' + fileName);
                                    }
                                }
                            );
                        } else {
                            console.log('FileOpener2 plugin bulunamadı');
                            alert('✅ DOCX dosyası başarıyla indirildi!\n\nDosya: ' + fileName + '\n\nDosya yöneticisinden açabilirsiniz.');
                        }
                    };
                    
                    fileWriter.onerror = function(error) {
                        console.error('DOCX dosya yazma hatası:', error);
                        alert('DOCX dosya yazma hatası: ' + error.message);
                    };
                    
                    // DOCX blob'unu yaz
                    fileWriter.write(docxBlob);
                    
                }, function(error) {
                    console.error('DOCX FileWriter oluşturma hatası:', error);
                    alert('DOCX dosya yazıcı oluşturma hatası: ' + error.message);
                });
                
            }, function(error) {
                console.error('DOCX dosya oluşturma hatası:', error);
                alert('DOCX dosya oluşturma hatası: ' + error.message);
            });
            
        }, function(error) {
            console.error('DOCX dizin erişim hatası:', error);
            alert('DOCX dosya sistemi erişim hatası: ' + error.message + '\n\nUygulama izinlerini kontrol edin.');
        });
        
    } catch (error) {
        console.error('Cordova DOCX dosya indirme hatası:', error);
        alert('Mobil DOCX dosya indirme hatası: ' + error.message);
    }
}

// Robust DOCX Generation using docx library
async function generateRobustDocx(exam) {
    // Use docx library from global window object (loaded via CDN)
    const { Document, Packer, Paragraph, Table, TableRow, TableCell, TextRun, AlignmentType, WidthType, BorderStyle, TableLayoutType } = window.docx;
    
    // Calculate dynamic sizes for single page fit
    const studentCount = exam.students.length;
    const criteriaCount = exam.criteriaWithDeadlines.length;
    
    console.log('DOCX Generation - Student count:', studentCount, 'Criteria count:', criteriaCount);
    
    // Create document sections
    const children = [];
    
    // Title
    children.push(
        new Paragraph({
            children: [
                new TextRun({
                    text: `${exam.class} ${exam.semester}. DÖNEM ${exam.name}`,
                    bold: true,
                    size: 24
                })
            ],
            alignment: AlignmentType.CENTER,
            spacing: { after: 200 }
        })
    );
    
    // Create table headers
    const headerRow1 = new TableRow({
        children: [
            new TableCell({
                children: [new Paragraph({
                    children: [new TextRun({ text: "OKUL NO", bold: true, size: 18, font: "Arial" })],
                    alignment: AlignmentType.CENTER
                })],
                rowSpan: 2
            }),
            new TableCell({
                children: [new Paragraph({
                    children: [new TextRun({ text: "AD SOYAD", bold: true, size: 18, font: "Arial" })],
                    alignment: AlignmentType.CENTER
                })],
                rowSpan: 2
            }),
            ...exam.criteriaWithDeadlines.map(c => 
                new TableCell({
                    children: [new Paragraph({
                        children: [new TextRun({ text: c.criteria, bold: true, size: headerFontSize, font: "Arial" })],
                        alignment: AlignmentType.CENTER
                    })]
                })
            ),
            new TableCell({
                children: [new Paragraph({
                    children: [new TextRun({ text: "TOPLAM", bold: true, size: 18, font: "Arial" })],
                    alignment: AlignmentType.CENTER
                })],
                rowSpan: 2
            })
        ]
    });
    
    // Second header row with deadlines and scoring
    const headerRow2 = new TableRow({
        children: [
            ...exam.criteriaWithDeadlines.map(c => 
                new TableCell({
                    children: [
                        new Paragraph({
                            children: [new TextRun({ 
                                text: c.deadline ? c.deadline.replace(/2025-/, '').replace(/-/, '/') : '../..', 
                                size: 18, 
                                color: "FF0000",
                                font: "Arial" 
                            })],
                            alignment: AlignmentType.CENTER,
                            spacing: { after: 0, before: 0 }
                        }),
                        new Paragraph({
                            children: [
                                new TextRun({ text: "G", size: 13, font: "Arial" }),
                                new TextRun({ text: "     ", size: 13 }),
                                new TextRun({ text: "İYİ", size: 13, font: "Arial" }),
                                new TextRun({ text: "     ", size: 13 }),
                                new TextRun({ text: "Çİ", size: 13, font: "Arial" })
                            ],
                            alignment: AlignmentType.CENTER,
                            spacing: { after: 0, before: 0 }
                        })
                    ]
                })
            )
        ]
    });
    
    // Dynamic font sizes based on class size for single page guarantee
    const baseFontSize = Math.max(16, 28 - Math.floor(studentCount / 3)); // Base font for numbers/totals
    const nameFontSize = Math.max(14, 24 - Math.floor(studentCount / 4)); // Names need to be slightly smaller
    const headerFontSize = Math.max(14, 26 - Math.floor(criteriaCount / 2)); // Header criteria text
    
    console.log('DOCX Dynamic sizes - Base:', baseFontSize/2, 'pt, Name:', nameFontSize/2, 'pt, Header:', headerFontSize/2, 'pt');
    
    // Student rows
    const studentRows = exam.students.map(student => {
        const totalScore = Object.values(exam.scores[student.id]).reduce((sum, score) => sum + (score || 0), 0);
        
        return new TableRow({
            children: [
                new TableCell({
                    children: [new Paragraph({
                        children: [new TextRun({ text: student.number.toString(), size: baseFontSize, font: "Arial" })],
                        alignment: AlignmentType.CENTER
                    })]
                }),
                new TableCell({
                    children: [new Paragraph({
                        children: [new TextRun({ text: student.name, size: nameFontSize, font: "Arial" })],
                        alignment: AlignmentType.LEFT
                    })]
                }),
                ...exam.criteriaWithDeadlines.map(criteria => {
                    const score = exam.scores[student.id][criteria.criteria];
                    const gMark = score === 10 ? '●' : '○';
                    const iyiMark = score === 15 ? '●' : '○';
                    const ciMark = score === 20 ? '●' : '○';
                    
                    return new TableCell({
                        children: [new Paragraph({
                            children: [
                                new TextRun({ text: gMark, size: 18, font: "Arial" }),
                                new TextRun({ text: "     ", size: 18 }),
                                new TextRun({ text: iyiMark, size: 18, font: "Arial" }),
                                new TextRun({ text: "     ", size: 18 }),
                                new TextRun({ text: ciMark, size: 18, font: "Arial" })
                            ],
                            alignment: AlignmentType.CENTER,
                            spacing: { after: 0, before: 0 }
                        })]
                    });
                }),
                new TableCell({
                    children: [new Paragraph({
                        children: [new TextRun({ text: totalScore.toString(), bold: true, size: baseFontSize, font: "Arial" })],
                        alignment: AlignmentType.CENTER
                    })]
                })
            ]
        });
    });
    
    // Create table
    const table = new Table({
        rows: [headerRow1, headerRow2, ...studentRows],
        width: {
            size: 10500, // Fixed width in twentieths of a point (~185mm)
            type: WidthType.DXA
        },
        layout: TableLayoutType.FIXED,
        columnWidths: [
            800,  // OKUL NO
            2500, // AD SOYAD  
            ...Array(criteriaCount).fill(Math.max(900, 1400 - criteriaCount * 50)), // Criteria columns
            800   // TOPLAM
        ],
        borders: {
            top: { style: BorderStyle.SINGLE, size: 1 },
            bottom: { style: BorderStyle.SINGLE, size: 1 },
            left: { style: BorderStyle.SINGLE, size: 1 },
            right: { style: BorderStyle.SINGLE, size: 1 },
            insideHorizontal: { style: BorderStyle.SINGLE, size: 1 },
            insideVertical: { style: BorderStyle.SINGLE, size: 1 }
        }
    });
    
    children.push(table);
    
    // Legend
    children.push(
        new Paragraph({
            children: [
                new TextRun({
                    text: "G: 10 PUAN     İYİ: 15 PUAN     Çİ: 20 PUAN",
                    bold: true,
                    size: 16
                })
            ],
            alignment: AlignmentType.CENTER,
            spacing: { before: 200 }
        })
    );
    
    // Create document
    const doc = new Document({
        sections: [{
            properties: {
                page: {
                    size: {
                        orientation: "portrait",
                        width: 11906, // A4 width in twentieths of a point
                        height: 16838 // A4 height in twentieths of a point
                    },
                    margin: {
                        top: 400,    // ~0.5 inches
                        right: 300,  // ~0.4 inches
                        bottom: 400,
                        left: 300
                    }
                }
            },
            children: children
        }]
    });
    
    // Generate blob
    return await Packer.toBlob(doc);
}

// Modal değişkenleri
let selectedExamForShare = null;
let isModalOpen = false;

// Modal açma fonksiyonu  
function openShareModal() {
    const examSelect = document.getElementById('report-exam-select');
    const examIndex = examSelect ? examSelect.value : '';
    
    console.log('openShareModal called, examIndex:', examIndex);
    console.log('Available exams:', appState.exams?.length || 0);
    
    // Sınav kontrolü
    if (!appState.exams || appState.exams.length === 0) {
        alert('Sistemde hiç sınav bulunamadı. Lütfen önce sınav oluşturun ve puanlayın.');
        return;
    }
    
    if (examIndex === '' || examIndex === null || examIndex === undefined) {
        alert('Lütfen önce rapor alınacak sınavı seçiniz.');
        return;
    }
    
    const exam = appState.exams[parseInt(examIndex)];
    if (!exam) {
        alert('Seçilen sınav bulunamadı. Lütfen sınav listesini yenileyin.');
        return;
    }
    
    // Seçilen sınavı global değişkende sakla
    selectedExamForShare = exam;
    console.log('Selected exam for sharing:', exam.name, '-', exam.class);
    
    // Modal'ı göster
    const modal = document.getElementById('share-modal');
    modal.classList.remove('hidden');
    isModalOpen = true;
    
    // Event listener'ları ekle (sadece açık değilse)
    modal.addEventListener('click', handleModalBackdropClick);
    document.addEventListener('keydown', handleEscapeKey);
}

// Modal kapama fonksiyonu
function closeShareModal() {
    const modal = document.getElementById('share-modal');
    modal.classList.add('hidden');
    selectedExamForShare = null;
    isModalOpen = false;
    
    // Event listener'ları temizle
    modal.removeEventListener('click', handleModalBackdropClick);
    document.removeEventListener('keydown', handleEscapeKey);
}

// Modal backdrop tıklama kontrolü
function handleModalBackdropClick(event) {
    if (event.target.id === 'share-modal') {
        closeShareModal();
    }
}

// ESC tuşu kontrolü
function handleEscapeKey(event) {
    if (event.key === 'Escape' && isModalOpen) {
        closeShareModal();
    }
}

// WhatsApp'a gönderme
function shareToWhatsApp() {
    const document = generateWordDocument();
    if (!document) return;
    
    closeShareModal();
    
    const message = `${document.exam.school} ${document.exam.class} sınıfı ${document.exam.semester}. dönem ${document.exam.name} sınav raporu.`;
    
    // Web ortamında WhatsApp Web
    const whatsappUrl = `https://web.whatsapp.com/send?text=${encodeURIComponent(message)}`;
    
    // Dosyayı indirdir ve kullanıcıya manuel paylaşım talimatı ver
    downloadWordFile(document.content, document.fileName);
    
    // Birkaç saniye sonra WhatsApp Web'i aç
    setTimeout(() => {
        window.open(whatsappUrl, '_blank');
        alert('Dosya indirildi. WhatsApp Web açıldığında dosyayı manuel olarak ekleyebilirsiniz.');
    }, 1000);
}

// Telegram'a gönderme
function shareToTelegram() {
    const document = generateWordDocument();
    if (!document) return;
    
    closeShareModal();
    
    const message = `${document.exam.school} ${document.exam.class} sınıfı ${document.exam.semester}. dönem ${document.exam.name} sınav raporu.`;
    
    // Web ortamında Telegram Web
    const telegramUrl = `https://t.me/share/url?url=${encodeURIComponent('Sınav Raporu')}&text=${encodeURIComponent(message)}`;
    
    // Dosyayı indirdir ve kullanıcıya manuel paylaşım talimatı ver
    downloadWordFile(document.content, document.fileName);
    
    // Birkaç saniye sonra Telegram Web'i aç
    setTimeout(() => {
        window.open(telegramUrl, '_blank');
        alert('Dosya indirildi. Telegram Web açıldığında dosyayı manuel olarak ekleyebilirsiniz.');
    }, 1000);
}

// E-Mail'e gönderme
function shareToEmail() {
    const document = generateWordDocument();
    if (!document) return;
    
    closeShareModal();
    
    const subject = `${document.exam.school} ${document.exam.class} Sınav Raporu`;
    const body = `${document.exam.school} ${document.exam.class} sınıfı ${document.exam.semester}. dönem ${document.exam.name} sınav raporu ektedir.`;
    
    // Web ortamında mailto
    const mailtoUrl = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    
    // Dosyayı indirdir ve kullanıcıya manuel ekleme talimatı ver
    downloadWordFile(document.content, document.fileName);
    
    // Email istemcisini aç
    window.location.href = mailtoUrl;
    alert('Dosya indirildi. Email programınızda yeni email açıldığında dosyayı manuel olarak ekleyebilirsiniz.');
}

// Diğer uygulamalara gönderme
function shareToOtherApps() {
    const document = generateWordDocument();
    if (!document) return;
    
    closeShareModal();
    
    // Web Share API ile dosya paylaşımını dene
    if (navigator.share) {
        try {
            const blob = new Blob([document.content], { type: 'application/msword' });
            const file = new File([blob], document.fileName, { type: 'application/msword' });
            
            navigator.share({
                title: 'Sınav Raporu',
                text: `${document.exam.class} ${document.exam.semester}. Dönem ${document.exam.name} Sınav Raporu`,
                files: [file]
            }).then(() => {
                console.log('Dosya başarıyla paylaşıldı');
            }).catch((error) => {
                console.log('Paylaşım hatası:', error);
                // Fallback olarak indirme
                downloadWordFile(document.content, document.fileName);
                alert('Paylaşım başarısız oldu. Dosya indirildi.');
            });
            return;
        } catch (error) {
            console.log('Web Share API hatası:', error);
        }
    }
    
    // Son fallback: doğrudan indirme
    downloadWordFile(document.content, document.fileName);
    alert('Dosya indirildi. İstediğiniz uygulamada manuel olarak paylaşabilirsiniz.');
}

// Doğrudan dosya indirme
function downloadDirectly() {
    const document = generateWordDocument();
    if (!document) return;
    
    closeShareModal();
    
    // Doğrudan indirme yap
    downloadWordFile(document.content, document.fileName);
    
    // Başarı mesajı
    setTimeout(() => {
        alert('Word belgesi başarıyla indirildi!');
    }, 500);
}

// Rapor sayfasından direkt DOCX indirme
function downloadReportDirectly() {
    const examIndex = document.getElementById('report-exam-select').value;
    if (examIndex === '') {
        alert('Lütfen önce bir sınav seçin.');
        return;
    }
    
    const exam = appState.exams[parseInt(examIndex)];
    if (!exam) {
        alert('Seçilen sınav bulunamadı.');
        return;
    }
    
    console.log('downloadReportDirectly başlatıldı');
    console.log('Exam verisi:', exam.name, exam.class);
    console.log('htmlDocx kütüphanesi mevcut mu?', typeof htmlDocx !== 'undefined');
    console.log('Browser support check: URL.createObjectURL:', typeof window.URL.createObjectURL);
    console.log('Browser support check: Blob:', typeof Blob);
    
    const fileName = `${exam.class}_${exam.semester}_DONEM_${exam.name}_SINAV_RAPORU`;
    
    try {
        // Rapor HTML'ini oluştur
        const reportData = buildReportHTML(exam, true);
        
        // Complete HTML document with proper A4 styling
        const htmlContent = `<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <title>${fileName}</title>
    <style>
        @page {
            size: A4 portrait;
            margin: 2cm 1.5cm;
        }
        body {
            font-family: Arial, sans-serif;
            font-size: 11pt;
            line-height: 1.2;
            margin: 0;
            padding: 0;
            color: #000;
            background-color: #fff;
        }
        table {
            width: 100%;
            border-collapse: collapse;
            margin: 10px 0;
            page-break-inside: avoid;
        }
        th, td {
            border: 1px solid #000;
            padding: 6px;
            text-align: center;
            font-size: 10pt;
        }
        th {
            background-color: #f0f0f0;
            font-weight: bold;
        }
        .student-name {
            text-align: left;
            font-weight: bold;
        }
        .report-header {
            text-align: center;
            font-size: 14pt;
            font-weight: bold;
            margin-bottom: 20px;
        }
        .report-info {
            margin-bottom: 15px;
            font-size: 11pt;
        }
        @media print {
            body { background-color: #f8f9fa !important; }
        }
    </style>
</head>
<body>
    ${reportData.content}
</body>
</html>`;
        
        // DOCX oluşturmayı dene
        if (typeof htmlDocx !== 'undefined') {
            try {
                console.log('DOCX oluşturuluyor...');
                const converted = htmlDocx.asBlob(htmlContent, {
                    orientation: 'portrait',
                    margins: { top: 800, left: 600, bottom: 800, right: 600 }
                });
                console.log('DOCX blob başarıyla oluşturuldu, boyut:', converted.size);
                downloadDocxFile(converted, fileName + '.docx');
                
                // Başarı mesajı
                setTimeout(() => {
                    alert('📄 DOCX raporu başarıyla indirildi!\n\nDosya: ' + fileName + '.docx');
                }, 500);
                return;
            } catch (docxError) {
                console.error('DOCX generation failed:', docxError);
                console.log('Fallback olarak DOC formatına geçiliyor...');
                
                // DOC formatına fallback
                try {
                    downloadWordFile(htmlContent, fileName + '.doc');
                    setTimeout(() => {
                        alert('⚠️ DOCX oluşturulamadı, DOC formatında indirildi!\n\nDosya: ' + fileName + '.doc\n\nBu dosya Word ile açılabilir.');
                    }, 500);
                    return;
                } catch (docError) {
                    console.error('DOC fallback also failed:', docError);
                    alert('Dosya indirme başarısız: ' + docxError.message + '\n\nTarayıcınızı güncelleyin veya farklı bir tarayıcı deneyin.');
                    return;
                }
            }
        } else {
            console.warn('htmlDocx kütüphanesi yüklenmedi, DOC formatına geçiliyor...');
            
            // DOC formatında indir
            try {
                downloadWordFile(htmlContent, fileName + '.doc');
                setTimeout(() => {
                    alert('📄 Rapor DOC formatında indirildi!\n\nDosya: ' + fileName + '.doc\n\nBu dosya Word ile açılabilir.');
                }, 500);
                return;
            } catch (docError) {
                console.error('DOC download failed:', docError);
                alert('Dosya indirme başarısız: ' + docError.message);
                return;
            }
        }
        
    } catch (error) {
        console.error('Export error:', error);
        alert('Rapor oluşturulurken hata oluştu: ' + error.message);
    }
}

// Word belge oluşturma fonksiyonu
function generateWordDocument() {
    console.log('generateWordDocument called');
    console.log('selectedExamForShare:', selectedExamForShare);
    
    if (!selectedExamForShare) {
        console.error('selectedExamForShare is null/undefined');
        alert('Sınav verisi bulunamadı. Lütfen sınavı tekrar seçin.');
        return null;
    }
    
    const exam = selectedExamForShare;
    const content = document.getElementById('report-content').innerHTML;
    const fileName = `${exam.class}_${exam.semester}_DONEM_${exam.name}_SINAV_RAPORU.doc`;
    
    // HTML içeriğini hazırla
    const htmlContent = `
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>${exam.class} ${exam.semester}. DÖNEM ${exam.name}</title>
    <style>
        body { font-family: Arial, sans-serif; margin: 20px; }
        table { border-collapse: collapse; width: 100%; }
        th, td { border: 1px solid #000; padding: 8px; text-align: center; }
        th { background-color: #f0f0f0; font-weight: bold; }
        .student-name { text-align: left; }
        .report-title { text-align: center; font-size: 16px; font-weight: bold; margin-bottom: 10px; }
        .score-legend { font-size: 12px; margin-top: 10px; text-align: center; }
    </style>
</head>
<body>
    ${content}
</body>
</html>`;

    return {
        exam: exam,
        content: htmlContent,
        fileName: fileName
    };
}

// PDF İndirme Fonksiyonu
function downloadReportAsPDF() {
    const examIndex = document.getElementById('report-exam-select').value;
    if (examIndex === '') {
        alert('Lütfen önce bir sınav seçin.');
        return;
    }
    
    const exam = appState.exams[parseInt(examIndex)];
    if (!exam) {
        alert('Seçilen sınav bulunamadı.');
        return;
    }
    
    console.log('PDF indirme başlatıldı:', exam.name, exam.class);
    
    // Kullanıcıya bilgi ver
    const loadingMsg = document.createElement('div');
    loadingMsg.id = 'pdf-loading';
    loadingMsg.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:rgba(0,0,0,0.8);color:white;padding:20px;border-radius:8px;z-index:9999;';
    loadingMsg.innerHTML = 'PDF oluşturuluyor, lütfen bekleyin...';
    document.body.appendChild(loadingMsg);
    
    try {
        // Rapor içeriğini hazırla
        const reportData = buildReportHTML(exam, true);
        
        // Geçici element oluştur
        const tempDiv = document.createElement('div');
        tempDiv.style.cssText = `
            position: absolute;
            left: -9999px;
            top: 0;
            width: 800px;
            background: white;
            padding: 20px;
            font-family: Arial, sans-serif;
            font-size: 12px;
            line-height: 1.2;
        `;
        tempDiv.innerHTML = reportData.content;
        document.body.appendChild(tempDiv);
        
        // html2canvas kullanarak görüntü oluştur
        html2canvas(tempDiv, {
            scale: 2,
            useCORS: true,
            allowTaint: true,
            backgroundColor: '#ffffff',
            width: 800,
            height: tempDiv.scrollHeight
        }).then(canvas => {
            try {
                // PDF oluştur
                const imgData = canvas.toDataURL('image/png');
                const { jsPDF } = window.jspdf;
                const pdf = new jsPDF({
                    orientation: 'portrait',
                    unit: 'mm',
                    format: 'a4'
                });
                
                // Sayfaya resmi ekle
                const imgWidth = 210; // A4 genişlik (mm)
                const pageHeight = 295; // A4 yükseklik (mm)
                const imgHeight = (canvas.height * imgWidth) / canvas.width;
                let heightLeft = imgHeight;
                
                let position = 0;
                
                // İlk sayfa
                pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
                heightLeft -= pageHeight;
                
                // Eğer içerik tek sayfaya sığmıyorsa ek sayfalar ekle
                while (heightLeft > 0) {
                    position = heightLeft - imgHeight;
                    pdf.addPage();
                    pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
                    heightLeft -= pageHeight;
                }
                
                // PDF'i indir
                const fileName = `${exam.class}_${exam.semester}_DONEM_${exam.name}_SINAV_RAPORU.pdf`;
                pdf.save(fileName);
                
                console.log('PDF başarıyla oluşturuldu:', fileName);
                
            } catch (pdfError) {
                console.error('PDF oluşturma hatası:', pdfError);
                alert('PDF oluşturulurken hata oluştu: ' + pdfError.message);
            } finally {
                // Temizlik
                document.body.removeChild(tempDiv);
                const loading = document.getElementById('pdf-loading');
                if (loading) document.body.removeChild(loading);
            }
        }).catch(canvasError => {
            console.error('Canvas oluşturma hatası:', canvasError);
            alert('Rapor görüntüsü oluşturulurken hata oluştu: ' + canvasError.message);
            
            // Temizlik
            document.body.removeChild(tempDiv);
            const loading = document.getElementById('pdf-loading');
            if (loading) document.body.removeChild(loading);
        });
        
    } catch (error) {
        console.error('PDF işlem hatası:', error);
        alert('PDF oluşturulurken hata oluştu: ' + error.message);
        
        // Temizlik
        const loading = document.getElementById('pdf-loading');
        if (loading) document.body.removeChild(loading);
    }
}


// Büyük harf dönüşümü için yardımcı fonksiyon
function addUppercaseTransform(elementId) {
    const element = document.getElementById(elementId);
    if (element) {
        if (elementId === 'student-number') {
            // Öğrenci numarası için sadece rakam kabul et
            element.addEventListener('input', function(e) {
                e.target.value = e.target.value.replace(/[^0-9]/g, '');
            });
        } else if (element.type !== 'number') {
            element.addEventListener('input', function(e) {
                try {
                    const cursorPosition = e.target.selectionStart;
                    e.target.value = e.target.value.toLocaleUpperCase('tr-TR');
                    if (cursorPosition !== null && e.target.setSelectionRange) {
                        e.target.setSelectionRange(cursorPosition, cursorPosition);
                    }
                } catch (err) {
                    // Güvenli fallback
                    e.target.value = e.target.value.toLocaleUpperCase('tr-TR');
                }
            });
        }
    }
}

// Tüm mevcut değerleri büyük harfe dönüştür
function normalizeExistingData() {
    // Okul isimlerini normalize et
    appState.schools.forEach(school => {
        school.name = school.name.toLocaleUpperCase('tr-TR');
        school.classes.forEach(classItem => {
            classItem.name = classItem.name.toLocaleUpperCase('tr-TR');
            classItem.students.forEach(student => {
                student.name = student.name.toLocaleUpperCase('tr-TR');
            });
        });
    });
    
    // Kriterleri normalize et
    Object.keys(appState.criteriaByGrade).forEach(grade => {
        appState.criteriaByGrade[grade] = appState.criteriaByGrade[grade].map(criteria => criteria.toLocaleUpperCase('tr-TR'));
    });
    
    // Sınavları normalize et
    appState.exams.forEach(exam => {
        exam.name = exam.name.toLocaleUpperCase('tr-TR');
        exam.school = exam.school.toLocaleUpperCase('tr-TR');
        exam.class = exam.class.toLocaleUpperCase('tr-TR');
        exam.students.forEach(student => {
            student.name = student.name.toLocaleUpperCase('tr-TR');
        });
        exam.criteriaWithDeadlines.forEach(cwd => {
            cwd.criteria = cwd.criteria.toLocaleUpperCase('tr-TR');
        });
    });
    
    saveAppState();
}

// Enter tuşu ile form gönderme
document.addEventListener('DOMContentLoaded', async function() {
    // İlk yüklemede giriş ekranını göster (Firebase henüz yüklenmedi)
    const loginSection = document.getElementById('login-section');
    const mainApp = document.getElementById('main-app-content');
    if (loginSection) loginSection.style.display = 'block';
    if (mainApp) mainApp.style.display = 'none';
    
    // Firebase redirect sonucunu bekle, sonra veri yükle
    document.addEventListener('firebaseReady', async function() {
        // Biraz bekle ki authentication state düzgün yüklensin
        setTimeout(async () => {
            if (dbSync.isUserSignedIn()) {
                await loadAppState();
                normalizeExistingData();
            }
            updateLoginUI();
        }, 1000);
    });
    
    // Büyük harf dönüşümü event listeners
    addUppercaseTransform('school-name');
    addUppercaseTransform('class-name');
    addUppercaseTransform('criteria-text');
    addUppercaseTransform('student-number');
    addUppercaseTransform('student-name');
    addUppercaseTransform('exam-name');
    
    // Enter tuşu event listeners
    document.getElementById('school-name').addEventListener('keypress', function(e) {
        if (e.key === 'Enter') addSchool();
    });
    
    document.getElementById('class-name').addEventListener('keypress', function(e) {
        if (e.key === 'Enter') addClass();
    });
    
    document.getElementById('criteria-text').addEventListener('keypress', function(e) {
        if (e.key === 'Enter') addCriteria();
    });
    
    document.getElementById('student-number').addEventListener('keypress', function(e) {
        if (e.key === 'Enter') {
            document.getElementById('student-name').focus();
        }
    });
    
    document.getElementById('student-name').addEventListener('keypress', function(e) {
        if (e.key === 'Enter') addStudent();
    });
    
    // Sınav formu değişiklik dinleyicileri
    document.getElementById('exam-name').addEventListener('input', updateExamSummary);
    document.getElementById('exam-school').addEventListener('change', updateExamSummary);
    document.getElementById('exam-semester').addEventListener('change', updateExamSummary);
    document.getElementById('exam-class').addEventListener('change', updateExamSummary);
    document.getElementById('exam-grade').addEventListener('change', updateExamSummary);
    
    // İlk sayfa yüklemesi
    navigateTo('anasayfa');
});


// PWA Service Worker kayıt
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js')
        .then(function(registration) {
            console.log('Service Worker registered successfully:', registration.scope);
        })
        .catch(function(error) {
            console.log('Service Worker registration failed:', error);
        });
}