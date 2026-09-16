/* =============================================
   RAMDHAN SUNMICA - INVENTORY MANAGEMENT SYSTEM
   JavaScript - All Functions
   ============================================= */

// ============================================
// FIREBASE CONFIG
// ============================================
const firebaseConfig = {
    apiKey: "AIzaSyBR-pd88NnQvRXgGpzsw9zmlyi3wcC0Pzk",
    authDomain: "ramdhan-inventory.firebaseapp.com",
    databaseURL: "https://ramdhan-inventory-default-rtdb.firebaseio.com",
    projectId: "ramdhan-inventory",
    storageBucket: "ramdhan-inventory.firebasestorage.app",
    messagingSenderId: "449872060172",
    appId: "1:449872060172:web:1ce04ea69e127ba8fdb329",
    measurementId: "G-V33Q9YM2V9"
};

// Initialize Firebase
firebase.initializeApp(firebaseConfig);
var db = firebase.database();
var inventoryRef = db.ref('inventory');
var subInventoriesRef = db.ref('subInventories');

// ============================================
// GLOBAL STATE
// ============================================
let inventory = [];           // Master inventory array
let filteredInventory = [];   // After search/filter/sort
let deleteTargetIndex = null; // Index of record to delete
let isLoading = false;        // Flag to prevent real-time listener loops
let currentInventory = 'main'; // Current active inventory ('main' or sub-inventory name)
let subInventories = {};      // { name: [...items...] }
let subInventoryRefs = {};    // { name: Firebase ref }
const SUB_INV_STORAGE_KEY = 'ramdhan_sub_inventories';

// Container definitions
const CONTAINERS = [
    'Upper 1','Upper 2','Upper 3','Upper 4','Upper 5',
    'Upper 6','Upper 7','Upper 8','Upper 9',
    'Lower 1','Lower 2','Lower 3','Lower 4','Lower 5',
    'Lower 6','Lower 7','Lower 8','Lower 9','Lower 10','Lower 11','Lower 12'
];

// ============================================
// INITIALIZATION
// ============================================
document.addEventListener('DOMContentLoaded', function() {
    // Check if already unlocked in this session
    if (sessionStorage.getItem('ramdhan_unlocked') === 'true') {
        unlockApp();
    } else {
        // Hide loading, show lock screen
        document.getElementById('loadingOverlay').classList.add('hidden');
    }

    // Enter key on password input
    document.getElementById('passwordInput').addEventListener('keydown', function(e) {
        if (e.key === 'Enter') checkPassword();
    });
});

/**
 * Check password and unlock the app
 */
function checkPassword() {
    var input = document.getElementById('passwordInput').value;
    var alertDiv = document.getElementById('passwordAlert');

    if (input === '9899') {
        sessionStorage.setItem('ramdhan_unlocked', 'true');
        unlockApp();
    } else {
        alertDiv.className = 'alert alert-glass-danger';
        alertDiv.textContent = 'Wrong password. Try again.';
        alertDiv.classList.remove('d-none');
        document.getElementById('passwordInput').value = '';
        document.getElementById('passwordInput').focus();
    }
}

/**
 * Unlock and show the main app
 */
function unlockApp() {
    document.getElementById('lockScreen').classList.add('hidden');
    document.getElementById('mainApp').style.display = '';

    // Load data and setup
    loadSubInventories();
    loadDefaultCSV();
    setupEventListeners();
    setupDropdownListeners();
    updateInventoryUI();

    // Save sub-inventories when tab is closed or hidden
    window.addEventListener('beforeunload', function() {
        if (currentInventory !== 'main') {
            subInventories[currentInventory] = inventory.slice();
        }
        saveSubInventories();
        saveToLocal();
    });

    // Also save when tab becomes hidden (alt-tab, switch tab, minimize)
    document.addEventListener('visibilitychange', function() {
        if (document.hidden) {
            if (currentInventory !== 'main') {
                subInventories[currentInventory] = inventory.slice();
            }
            saveSubInventories();
            saveToLocal();
        }
    });

    setTimeout(function() {
        document.getElementById('loadingOverlay').classList.add('hidden');
    }, 800);
}

/**
 * Set up all event listeners using event delegation
 */
function setupEventListeners() {
    // Search input
    document.getElementById('searchInput').addEventListener('input', debounce(function() {
        applyFilters();
    }, 200));

    // Sort dropdown
    document.getElementById('sortSelect').addEventListener('change', function() {
        applyFilters();
    });

    // Filter dropdown
    document.getElementById('filterSelect').addEventListener('change', function() {
        applyFilters();
    });

    // CSV file input
    document.getElementById('csvFileInput').addEventListener('change', function(e) {
        handleFileImport(e);
    });

    // Global search input
    document.getElementById('globalSearchInput').addEventListener('input', debounce(function() {
        runGlobalSearch();
    }, 200));

    // Delete confirmation button
    document.getElementById('confirmDeleteBtn').addEventListener('click', function() {
        confirmDelete();
    });

    // Event delegation for table cell editing
    document.getElementById('inventoryTableBody').addEventListener('blur', function(e) {
        if (e.target.hasAttribute('contenteditable') && e.target.dataset.field) {
            handleCellEdit(e.target);
        }
    }, true);

    // Enter key on editable cells
    document.getElementById('inventoryTableBody').addEventListener('keydown', function(e) {
        if (e.key === 'Enter' && e.target.hasAttribute('contenteditable')) {
            e.preventDefault();
            e.target.blur();
        }
    });

    // Container card clicks (event delegation)
    document.getElementById('upperContainers').addEventListener('click', function(e) {
        const card = e.target.closest('.container-card');
        if (card) handleContainerClick(card);
    });

    document.getElementById('lowerContainers').addEventListener('click', function(e) {
        const card = e.target.closest('.container-card');
        if (card) handleContainerClick(card);
    });

    // Auto-set serial number when form loads
    updateSerialNumber();

    // Set up sell form listeners
    setupSellListeners();
}

// ============================================
// FIREBASE PERSISTENCE
// ============================================

/**
 * Save current inventory to Firebase
 */
function saveToFirebase() {
    if (isLoading) return; // Don't save while loading
    inventoryRef.set(inventory);
}

/**
 * Load inventory from Firebase
 * @returns {Promise} Resolves when data is loaded
 */
function loadFromFirebase() {
    return inventoryRef.once('value').then(function(snapshot) {
        var data = snapshot.val();
        if (data && Array.isArray(data) && data.length > 0) {
            return data;
        }
        return null;
    });
}

/**
 * Set up real-time listener for Firebase changes
 */
function setupFirebaseListener() {
    inventoryRef.on('value', function(snapshot) {
        if (isLoading) return; // Skip if we're the ones who saved
        if (currentInventory !== 'main') return; // Skip if viewing sub-inventory

        var data = snapshot.val();
        if (data && Array.isArray(data)) {
            inventory = data;
        } else {
            inventory = [];
        }
        filteredInventory = inventory.slice();
        renderAll();
    });
}

// Keep localStorage as offline fallback
function saveToLocal() {
    try {
        localStorage.setItem('ramdhan_inventory', JSON.stringify(inventory));
    } catch (e) {}
}

function loadFromLocal() {
    try {
        var data = localStorage.getItem('ramdhan_inventory');
        return data ? JSON.parse(data) : null;
    } catch (e) {
        return null;
    }
}

/**
 * Save current inventory to the right location (Firebase for main, localStorage for sub)
 */
function saveCurrentInventory() {
    if (currentInventory === 'main') {
        saveToFirebase();
        saveToLocal();
    } else {
        subInventories[currentInventory] = inventory.slice();
        saveSubInventories();
    }
    renderInventorySelector();
}

// ============================================
// SUB-INVENTORY MANAGEMENT
// ============================================

/**
 * Load all sub-inventories from Firebase (with localStorage fallback)
 */
function loadSubInventories() {
    subInventoriesRef.once('value').then(function(snapshot) {
        var data = snapshot.val();
        if (data && typeof data === 'object') {
            subInventories = data;
        } else {
            // Try localStorage fallback
            var local = localStorage.getItem(SUB_INV_STORAGE_KEY);
            subInventories = local ? JSON.parse(local) : {};
        }
        renderInventorySelector();
    }).catch(function() {
        // Firebase failed, use localStorage
        try {
            var local = localStorage.getItem(SUB_INV_STORAGE_KEY);
            subInventories = local ? JSON.parse(local) : {};
        } catch (e) {
            subInventories = {};
        }
        renderInventorySelector();
    });
}

/**
 * Save all sub-inventories to localStorage
 */
function saveSubInventories() {
    try {
        // Save to Firebase
        subInventoriesRef.set(subInventories);
        // Also save to localStorage as backup
        localStorage.setItem(SUB_INV_STORAGE_KEY, JSON.stringify(subInventories));
    } catch (e) {
        console.error('Failed to save sub-inventories:', e);
    }
}

/**
 * Get list of sub-inventory names
 * @returns {Array} Array of names
 */
function getSubInventoryNames() {
    return Object.keys(subInventories);
}

/**
 * Create a new sub-inventory
 * @param {string} name - Name for the sub-inventory
 */
function createSubInventory(name) {
    name = name.trim();
    if (!name) return;
    if (name === 'main') { showToast('Cannot use "main" as name', 'warning'); return; }

    if (!subInventories[name]) {
        subInventories[name] = [];
        saveSubInventories();
        showToast('"' + name + ' Inventory" created', 'success');
    }
    switchToInventory(name);
}

/**
 * Switch to a different inventory
 * @param {string} name - 'main' or sub-inventory name
 */
function switchToInventory(name) {
    // Save current inventory if it's a sub-inventory
    if (currentInventory !== 'main') {
        saveSubInventories();
    }

    currentInventory = name;

    if (name === 'main') {
        // Load main inventory from Firebase/localStorage
        inventory = [];
        filteredInventory = [];
        loadDefaultCSV();
    } else {
        // Load sub-inventory from localStorage
        inventory = subInventories[name] ? subInventories[name].slice() : [];
        filteredInventory = inventory.slice();
        renderAll();
    }

    updateInventoryUI();
}

/**
 * Delete a sub-inventory
 * @param {string} name - Name of sub-inventory to delete
 */
function deleteSubInventory(name) {
    if (!confirm('Delete "' + name + ' Inventory" and all its items?')) return;

    delete subInventories[name];
    saveSubInventories();

    // If we're currently viewing it, switch back to main
    if (currentInventory === name) {
        switchToInventory('main');
    } else {
        updateInventoryUI();
    }
    showToast('"' + name + ' Inventory" deleted', 'success');
}

/**
 * Delete current sub-inventory (called from the banner button)
 */
function deleteCurrentSubInventory() {
    if (currentInventory !== 'main') {
        deleteSubInventory(currentInventory);
    }
}

/**
 * Update all UI elements for inventory selector
 */
function updateInventoryUI() {
    var isSub = currentInventory !== 'main';

    // Show/hide selector wrapper
    var selectorWrapper = document.getElementById('inventorySelectorWrapper');
    if (selectorWrapper) {
        selectorWrapper.style.display = '';
    }

    // Update current label
    var label = document.getElementById('currentInventoryLabel');
    if (label) {
        label.textContent = isSub ? currentInventory + ' Inventory' : 'Main Inventory';
    }

    // Show/hide title banner
    var banner = document.getElementById('inventoryTitleBanner');
    var titleText = document.getElementById('inventoryTitleText');
    if (banner) {
        banner.style.display = isSub ? '' : 'none';
    }
    if (titleText) {
        titleText.textContent = isSub ? currentInventory + ' Inventory' : '';
    }

    // Render selector dropdown list
    renderInventorySelector();
}

/**
 * Render the inventory selector dropdown
 */
function renderInventorySelector() {
    var container = document.getElementById('inventorySelectorList');
    if (!container) return;

    var names = getSubInventoryNames();
    var html = '';

    // Main inventory always first
    html += '<div class="selector-item' + (currentInventory === 'main' ? ' active' : '') + '" onclick="switchToInventory(\'main\')">' +
                '<span class="item-label"><i class="bi bi-box-seam me-2"></i>Main Inventory</span>' +
            '</div>';

    // Sub-inventories
    for (var i = 0; i < names.length; i++) {
        var n = names[i];
        var count = subInventories[n] ? subInventories[n].length : 0;
        html += '<div class="selector-item' + (currentInventory === n ? ' active' : '') + '" onclick="switchToInventory(\'' + n.replace(/'/g, "\\'") + '\')">' +
                    '<span class="item-label"><i class="bi bi-folder2 me-2"></i>' + escapeHtml(n) + ' <small class="text-muted">(' + count + ')</small></span>' +
                    '<button class="btn-delete-sub" onclick="event.stopPropagation(); deleteSubInventory(\'' + n.replace(/'/g, "\\'") + '\')" title="Delete">' +
                        '<i class="bi bi-trash"></i>' +
                    '</button>' +
                '</div>';
    }

    if (names.length === 0) {
        html += '<div class="dropdown-empty-msg">No sub-inventories yet</div>';
    }

    container.innerHTML = html;
}

// ============================================
// CSV LOADING & PARSING
// ============================================

/**
 * Load inventory: try Firebase first, then localStorage, then default CSV
 */
function loadDefaultCSV() {
    isLoading = true;

    loadFromFirebase()
        .then(function(data) {
            if (data) {
                inventory = data;
                saveToLocal(); // keep localStorage in sync
            } else {
                // No Firebase data, try localStorage
                var local = loadFromLocal();
                if (local && local.length > 0) {
                    inventory = local;
                    saveToFirebase(); // push to Firebase
                } else {
                    // No local data either, load default CSV
                    return fetch('inventory.csv').then(function(response) {
                        if (!response.ok) throw new Error('CSV not found');
                        return response.text();
                    }).then(function(csvText) {
                        inventory = parseCSV(csvText);
                        saveToFirebase();
                        saveToLocal();
                    }).catch(function() {
                        inventory = [];
                    });
                }
            }
        })
        .catch(function(error) {
            console.warn('Firebase load failed, using localStorage:', error);
            var local = loadFromLocal();
            if (local && local.length > 0) {
                inventory = local;
            }
        })
        .then(function() {
            isLoading = false;
            filteredInventory = inventory.slice();
            renderAll();
            setupFirebaseListener();
        });
}

/**
 * Parse CSV text into array of objects
 * @param {string} csvText - Raw CSV content
 * @returns {Array} Array of inventory objects
 */
function parseCSV(csvText) {
    var lines = csvText.trim().split('\n');
    if (lines.length < 2) return [];

    // Get headers
    var headers = lines[0].split(',').map(function(h) {
        return h.trim().toLowerCase();
    });

    var data = [];
    for (var i = 1; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line) continue;

        var values = parseCSVLine(line);
        if (values.length < headers.length) continue;

        var item = {};
        for (var j = 0; j < headers.length; j++) {
            item[headers[j]] = values[j].trim();
        }

        // Convert stock to number
        item.stock = parseInt(item.stock) || 0;
        item.serial = parseInt(item.serial) || (i);

        data.push(item);
    }
    return data;
}

/**
 * Parse a single CSV line handling quoted fields
 * @param {string} line - CSV line
 * @returns {Array} Array of values
 */
function parseCSVLine(line) {
    var result = [];
    var current = '';
    var inQuotes = false;

    for (var i = 0; i < line.length; i++) {
        var ch = line[i];
        if (ch === '"') {
            inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) {
            result.push(current);
            current = '';
        } else {
            current += ch;
        }
    }
    result.push(current);
    return result;
}

// ============================================
// RENDERING FUNCTIONS
// ============================================

/**
 * Render all sections of the application
 */
function renderAll() {
    renderDashboard();
    renderContainers();
    renderTable();
    updateSerialNumber();
}

/**
 * Render dashboard statistics cards
 */
function renderDashboard() {
    var totalContainers = CONTAINERS.length;
    var totalItems = inventory.length;
    var totalSheets = 0;
    var lowStock = 0;
    var outOfStock = 0;

    for (var i = 0; i < inventory.length; i++) {
        var stock = inventory[i].stock;
        totalSheets += stock;
        if (stock === 0) outOfStock++;
        else if (stock <= 5) lowStock++;
    }

    var html = '';
    html += createStatCard('bi-box-seam', totalContainers, 'Total Containers', 'stat-total');
    html += createStatCard('bi-layers', totalItems, 'Inventory Items', 'stat-items');
    html += createStatCard('bi-stack', totalSheets, 'Available Sheets', 'stat-sheets');
    html += createStatCard('bi-exclamation-triangle', lowStock, 'Low Stock', 'stat-low');
    html += createStatCard('bi-x-circle', outOfStock, 'Out of Stock', 'stat-out');

    document.getElementById('dashboardCards').innerHTML = html;
}

/**
 * Create a single dashboard stat card HTML
 * @param {string} icon - Bootstrap icon class
 * @param {number} value - Stat value
 * @param {string} label - Stat label
 * @param {string} cssClass - Additional CSS class
 * @returns {string} HTML string
 */
function createStatCard(icon, value, label, cssClass) {
    return '<div class="col-xl col-lg col-md-4 col-6">' +
        '<div class="glass-card stat-card ' + cssClass + '">' +
            '<div class="stat-icon"><i class="bi ' + icon + '"></i></div>' +
            '<div class="stat-value">' + value.toLocaleString() + '</div>' +
            '<div class="stat-label">' + label + '</div>' +
        '</div>' +
    '</div>';
}

/**
 * Render all 18 container cards
 */
function renderContainers() {
    var upperHtml = '';
    var lowerHtml = '';

    for (var i = 0; i < CONTAINERS.length; i++) {
        var name = CONTAINERS[i];
        var stats = getContainerStats(name);
        var cardHtml = createContainerCard(name, stats);

        if (name.startsWith('Upper')) {
            upperHtml += cardHtml;
        } else {
            lowerHtml += cardHtml;
        }
    }

    document.getElementById('upperContainers').innerHTML = upperHtml;
    document.getElementById('lowerContainers').innerHTML = lowerHtml;
}

/**
 * Get statistics for a specific container
 * @param {string} containerName - Container name
 * @returns {Object} Container statistics
 */
function getContainerStats(containerName) {
    var items = 0;
    var sheets = 0;
    var lowCount = 0;

    for (var i = 0; i < inventory.length; i++) {
        if (inventory[i].container === containerName) {
            items++;
            sheets += inventory[i].stock;
            if (inventory[i].stock > 0 && inventory[i].stock <= 5) {
                lowCount++;
            }
        }
    }

    return { items: items, sheets: sheets, lowCount: lowCount };
}

/**
 * Create a container card HTML
 * @param {string} name - Container name
 * @param {Object} stats - Container statistics
 * @returns {string} HTML string
 */
function createContainerCard(name, stats) {
    var colClass = 'col-xl-2 col-lg-3 col-md-4 col-6';
    var lowBadge = stats.lowCount > 0
        ? '<span class="low-stock-badge">' + stats.lowCount + ' low</span>'
        : '';

    return '<div class="' + colClass + '">' +
        '<div class="glass-card container-card" data-container="' + name + '">' +
            lowBadge +
            '<div class="container-name">' + name + '</div>' +
            '<div class="container-stat"><span>Items</span><span>' + stats.items + '</span></div>' +
            '<div class="container-stat"><span>Sheets</span><span>' + stats.sheets + '</span></div>' +
            '<div class="container-stat"><span>Low Stock</span><span>' + stats.lowCount + '</span></div>' +
        '</div>' +
    '</div>';
}

/**
 * Render the inventory table
 */
function renderTable() {
    var tbody = document.getElementById('inventoryTableBody');
    var emptyState = document.getElementById('emptyState');
    var data = filteredInventory;

    if (data.length === 0) {
        tbody.innerHTML = '';
        emptyState.classList.remove('d-none');
        return;
    }

    emptyState.classList.add('d-none');
    var html = '';

    for (var i = 0; i < data.length; i++) {
        var item = data[i];
        var stockClass = getStockClass(item.stock);
        var rowClass = getRowClass(item.stock);
        var stockBadge = getStockBadge(item.stock);

        html += '<tr class="' + rowClass + '">' +
            '<td>' + item.serial + '</td>' +
            '<td contenteditable="true" data-field="material" data-index="' + i + '">' + escapeHtml(item.material) + '</td>' +
            '<td contenteditable="true" data-field="code" data-index="' + i + '">' + escapeHtml(item.code) + '</td>' +
            '<td contenteditable="true" data-field="stock" data-index="' + i + '" class="text-center">' + item.stock + '</td>' +
            '<td><span class="container-text" id="containerText_' + i + '">' + escapeHtml(item.container) + '</span> <button class="btn btn-glass-primary btn-sm" onclick="showContainerPicker(' + i + ')" title="Change Container"><i class="bi bi-pencil-square"></i></button></td>' +
            '<td class="text-center">' +
                '<button class="btn btn-delete btn-sm" onclick="deleteRecord(' + i + ')" title="Delete">' +
                    '<i class="bi bi-trash"></i>' +
                '</button>' +
            '</td>' +
        '</tr>';
    }

    tbody.innerHTML = html;
}

// ============================================
// STOCK CLASS HELPERS
// ============================================

/**
 * Get CSS class based on stock level
 * @param {number} stock - Stock quantity
 * @returns {string} CSS class name
 */
function getStockClass(stock) {
    if (stock === 0) return 'stock-out';
    if (stock <= 5) return 'stock-low';
    return 'stock-ok';
}

/**
 * Get row highlight class based on stock
 * @param {number} stock - Stock quantity
 * @returns {string} CSS class name
 */
function getRowClass(stock) {
    if (stock === 0) return 'row-stock-out';
    if (stock <= 5) return 'row-stock-low';
    return 'row-stock-ok';
}

/**
 * Get stock badge HTML
 * @param {number} stock - Stock quantity
 * @returns {string} HTML string
 */
function getStockBadge(stock) {
    var cls = getStockClass(stock);
    return '<span class="stock-badge ' + cls + '">' + stock + '</span>';
}

// ============================================
// SEARCH, SORT & FILTER
// ============================================

/**
 * Apply all filters: search + sort + filter
 */
function applyFilters() {
    var searchVal = document.getElementById('searchInput').value.toLowerCase().trim();
    var sortVal = document.getElementById('sortSelect').value;
    var filterVal = document.getElementById('filterSelect').value;

    // Start with full inventory
    var result = inventory.slice();

    // Apply search
    if (searchVal) {
        result = result.filter(function(item) {
            return item.material.toLowerCase().indexOf(searchVal) !== -1 ||
                   item.code.toLowerCase().indexOf(searchVal) !== -1 ||
                   item.container.toLowerCase().indexOf(searchVal) !== -1;
        });
    }

    // Apply container filter
    if (filterVal === 'upper') {
        result = result.filter(function(item) {
            return item.container.startsWith('Upper');
        });
    } else if (filterVal === 'lower') {
        result = result.filter(function(item) {
            return item.container.startsWith('Lower');
        });
    } else if (filterVal === 'low') {
        result = result.filter(function(item) {
            return item.stock > 0 && item.stock <= 5;
        });
    } else if (filterVal === 'out') {
        result = result.filter(function(item) {
            return item.stock === 0;
        });
    }

    // Apply sort
    if (sortVal) {
        var parts = sortVal.split('-');
        var field = parts[0];
        var direction = parts[1];

        result.sort(function(a, b) {
            var valA, valB;
            if (field === 'stock') {
                valA = a.stock;
                valB = b.stock;
            } else if (field === 'material') {
                valA = a.material.toLowerCase();
                valB = b.material.toLowerCase();
            } else if (field === 'code') {
                // Smart code sorting: extract numeric part for proper number sorting
                valA = extractNumericCode(a.code);
                valB = extractNumericCode(b.code);
                
                // If both are numbers, compare numerically
                if (valA.isNumeric && valB.isNumeric) {
                    return direction === 'asc' ? valA.value - valB.value : valB.value - valA.value;
                }
                
                // Fallback to string comparison
                valA = a.code.toLowerCase();
                valB = b.code.toLowerCase();
            } else {
                return 0;
            }

            if (valA < valB) return direction === 'asc' ? -1 : 1;
            if (valA > valB) return direction === 'asc' ? 1 : -1;
            return 0;
        });
    }

    filteredInventory = result;
    renderTable();
}

/**
 * Extract numeric value from code string for proper sorting
 * Handles: "9442", "94.42", "9442*", "*9442", "abc123", etc.
 * @param {string} code - The code string
 * @returns {object} - { value: number, isNumeric: boolean }
 */
function extractNumericCode(code) {
    if (!code) return { value: 0, isNumeric: false };
    
    // Remove all non-numeric characters except dots and minus
    var cleaned = code.replace(/[^0-9.\-]/g, '');
    
    // Handle multiple dots - keep only first one
    var firstDotIndex = cleaned.indexOf('.');
    if (firstDotIndex !== -1) {
        cleaned = cleaned.substring(0, firstDotIndex + 1) + 
                  cleaned.substring(firstDotIndex + 1).replace(/\./g, '');
    }
    
    // Try to parse as number
    var num = parseFloat(cleaned);
    
    if (!isNaN(num)) {
        return { value: num, isNumeric: true };
    }
    
    // Not a number, return original for string comparison
    return { value: code.toLowerCase(), isNumeric: false };
}

// ============================================
// CONTAINER CLICK HANDLER
// ============================================

/**
 * Handle click on a container card to filter inventory
 * @param {HTMLElement} card - The container card element
 */
function handleContainerClick(card) {
    var containerName = card.dataset.container;

    // Toggle active state
    var allCards = document.querySelectorAll('.container-card');
    var isActive = card.classList.contains('active');

    allCards.forEach(function(c) {
        c.classList.remove('active');
    });

    if (!isActive) {
        card.classList.add('active');
        // Set filter to show only this container
        document.getElementById('searchInput').value = '';
        document.getElementById('filterSelect').value = '';
        document.getElementById('sortSelect').value = '';

        filteredInventory = inventory.filter(function(item) {
            return item.container === containerName;
        });
    } else {
        filteredInventory = inventory.slice();
    }

    renderTable();

    // Scroll to inventory table
    document.getElementById('inventory').scrollIntoView({ behavior: 'smooth' });
}

/**
 * Show container picker dropdown for a row
 * @param {number} index - Index in filteredInventory
 */
function showContainerPicker(index) {
    var item = filteredInventory[index];
    var origIndex = getOriginalIndex(index);

    // Remove any existing picker
    var existing = document.querySelector('.container-picker-popup');
    if (existing) existing.remove();

    // Build picker HTML
    var picker = document.createElement('div');
    picker.className = 'container-picker-popup';
    var optionsHtml = '';
    for (var c = 0; c < CONTAINERS.length; c++) {
        var activeClass = CONTAINERS[c] === item.container ? ' active' : '';
        optionsHtml += '<div class="picker-option' + activeClass + '" onclick="pickContainer(' + index + ',\'' + CONTAINERS[c] + '\')">' + CONTAINERS[c] + '</div>';
    }
    picker.innerHTML = '<div class="picker-header">Select Container</div>' + optionsHtml;

    // Position near the button
    var btn = document.querySelector('[onclick="showContainerPicker(' + index + ')"]');
    if (btn) {
        btn.parentElement.style.position = 'relative';
        btn.parentElement.appendChild(picker);
    }
}

/**
 * Pick a container from the picker
 * @param {number} index - Index in filteredInventory
 * @param {string} containerName - Selected container
 */
function pickContainer(index, containerName) {
    var origIndex = getOriginalIndex(index);
    var oldContainer = inventory[origIndex].container;

    if (oldContainer === containerName) return;

    if (!confirm('Move "' + inventory[origIndex].material + '" from ' + oldContainer + ' to ' + containerName + '?')) {
        return;
    }

    inventory[origIndex].container = containerName;
    filteredInventory[index].container = containerName;

    renderTable();
    renderDashboard();
    renderContainers();
    saveCurrentInventory();

    showToast('Container changed to ' + containerName, 'success');
}

// Close picker when clicking outside
document.addEventListener('click', function(e) {
    if (!e.target.closest('.container-picker-popup') && !e.target.closest('[onclick^="showContainerPicker"]')) {
        var picker = document.querySelector('.container-picker-popup');
        if (picker) picker.remove();
    }
});

// ============================================
// CONTAINER TOGGLE
// ============================================
function toggleContainers() {
    var content = document.getElementById('containersContent');
    var btnText = document.getElementById('toggleBtnText');
    var btnIcon = document.querySelector('#toggleContainersBtn i');

    if (content.classList.contains('d-none')) {
        content.classList.remove('d-none');
        btnText.textContent = 'Hide Containers';
        btnIcon.className = 'bi bi-eye-slash me-1';
    } else {
        content.classList.add('d-none');
        btnText.textContent = 'Show Containers';
        btnIcon.className = 'bi bi-eye me-1';
    }
}

// ============================================
// INLINE CELL EDITING
// ============================================

/**
 * Handle editing of a table cell
 * @param {HTMLElement} cell - The edited cell
 */
function handleCellEdit(cell) {
    var index = parseInt(cell.dataset.index);
    var field = cell.dataset.field;
    var newValue = cell.textContent.trim();
    var oldValue = filteredInventory[index][field];

    if (!newValue && field !== 'stock') {
        cell.textContent = oldValue;
        showToast('Field cannot be empty', 'error');
        return;
    }

    // Special handling for stock field
    if (field === 'stock') {
        var numVal = parseInt(newValue);
        if (isNaN(numVal) || numVal < 0) {
            cell.textContent = oldValue;
            showToast('Enter a valid stock number (0 or more)', 'error');
            return;
        }
        newValue = numVal;
    }

    // Skip if no change
    if (newValue === oldValue) return;

    // Confirmation
    if (!confirm('Change ' + field + ' from "' + oldValue + '" to "' + newValue + '"?')) {
        cell.textContent = oldValue;
        return;
    }

    // Update the data
    var origIndex = getOriginalIndex(index);
    inventory[origIndex][field] = newValue;
    filteredInventory[index][field] = newValue;

    // If stock changed, re-render table to update row highlights and badges
    if (field === 'stock') {
        renderTable();
    }

    // Update dashboard and containers
    renderDashboard();
    renderContainers();
    saveCurrentInventory();

    showToast('Record updated', 'success');
}

/**
 * Get original inventory index from filtered index
 * @param {number} filteredIdx - Index in filteredInventory
 * @returns {number} Index in inventory
 */
function getOriginalIndex(filteredIdx) {
    var item = filteredInventory[filteredIdx];
    for (var i = 0; i < inventory.length; i++) {
        if (inventory[i].serial === item.serial && inventory[i].code === item.code) {
            return i;
        }
    }
    return filteredIdx;
}

// ============================================
// ADD RECORD
// ============================================

/**
 * Add a new inventory record from the form
 * @param {Event} event - Form submit event
 * @returns {boolean} false to prevent form submission
 */
function addRecord(event) {
    event.preventDefault();

    var material = document.getElementById('materialInput').value.trim();
    var code = document.getElementById('codeInput').value.trim().toUpperCase();
    var stock = parseInt(document.getElementById('stockInput').value);
    var container = document.getElementById('containerInput').value;
    var alertDiv = document.getElementById('formAlert');

    // Validation: empty fields
    if (!material || !code || isNaN(stock) || !container) {
        alertDiv.className = 'alert alert-glass-warning';
        alertDiv.textContent = 'Please fill in all fields.';
        alertDiv.classList.remove('d-none');
        return false;
    }

    // Validation: negative stock
    if (stock < 0) {
        alertDiv.className = 'alert alert-glass-warning';
        alertDiv.textContent = 'Stock cannot be negative.';
        alertDiv.classList.remove('d-none');
        return false;
    }

    // Generate new serial number
    var newSerial = 1;
    if (inventory.length > 0) {
        var maxSerial = 0;
        for (var j = 0; j < inventory.length; j++) {
            if (inventory[j].serial > maxSerial) {
                maxSerial = inventory[j].serial;
            }
        }
        newSerial = maxSerial + 1;
    }

    // Create new record
    var newRecord = {
        serial: newSerial,
        material: material,
        code: code,
        stock: stock,
        container: container
    };

    // Add to inventory
    inventory.push(newRecord);
    filteredInventory = inventory.slice();
    saveCurrentInventory();

    // Re-apply current filters
    applyFilters();

    // Update all displays
    renderDashboard();
    renderContainers();
    renderTable();
    updateSerialNumber();

    // Reset form
    resetForm();

    // Show success
    alertDiv.className = 'alert alert-glass-success';
    alertDiv.textContent = 'Record added successfully! Serial #' + newSerial;
    alertDiv.classList.remove('d-none');

    // Auto-hide alert after 3 seconds
    setTimeout(function() {
        alertDiv.classList.add('d-none');
    }, 3000);

    showToast('Record added successfully', 'success');

    // Scroll to inventory
    document.getElementById('inventory').scrollIntoView({ behavior: 'smooth' });

    return false;
}

// ============================================
// DELETE RECORD
// ============================================

/**
 * Show delete confirmation modal
 * @param {number} filteredIndex - Index in filtered inventory
 */
function deleteRecord(filteredIndex) {
    var item = filteredInventory[filteredIndex];
    deleteTargetIndex = filteredIndex;

    var info = item.material + ' (' + item.code + ') - ' + item.container;
    document.getElementById('deleteRecordInfo').textContent = info;

    var modal = new bootstrap.Modal(document.getElementById('deleteModal'));
    modal.show();
}

/**
 * Confirm and execute deletion
 */
function confirmDelete() {
    if (deleteTargetIndex === null) return;

    var item = filteredInventory[deleteTargetIndex];

    // Find and remove from master inventory
    for (var i = 0; i < inventory.length; i++) {
        if (inventory[i].serial === item.serial && inventory[i].code === item.code) {
            inventory.splice(i, 1);
            break;
        }
    }

    // Remove from filtered
    filteredInventory.splice(deleteTargetIndex, 1);
    saveCurrentInventory();

    // Update displays
    renderDashboard();
    renderContainers();
    renderTable();

    // Close modal
    var modal = bootstrap.Modal.getInstance(document.getElementById('deleteModal'));
    modal.hide();

    deleteTargetIndex = null;
    showToast('Record deleted', 'success');
}

// ============================================
// SELL / REMOVE SHEET
// ============================================

var sellSelectedItem = null; // Currently selected item for selling

/**
 * Set up sell form event listeners
 */
function setupSellListeners() {
    var sellCodeInput = document.getElementById('sellCodeInput');
    var searchResults = document.getElementById('sellSearchResults');
    if (!sellCodeInput || !searchResults) return; // Sell form not present

    // Live search on code input
    sellCodeInput.addEventListener('input', function() {
        var query = this.value.trim().toLowerCase();
        sellSelectedItem = null;
        document.getElementById('sellPreview').classList.add('d-none');
        document.getElementById('sellBtn').disabled = true;

        if (query.length === 0) {
            searchResults.classList.add('d-none');
            return;
        }

        // Search inventory by code or material
        var matches = [];
        for (var i = 0; i < inventory.length; i++) {
            var item = inventory[i];
            if (item.code.toLowerCase().indexOf(query) !== -1 ||
                item.material.toLowerCase().indexOf(query) !== -1) {
                matches.push(item);
            }
        }

        if (matches.length === 0) {
            searchResults.innerHTML = '<div class="no-results">No items found</div>';
            searchResults.classList.remove('d-none');
            return;
        }

        var html = '';
        for (var j = 0; j < matches.length; j++) {
            var m = matches[j];
            var stockCls = getStockClass(m.stock);
            html += '<div class="search-item" data-code="' + escapeHtml(m.code) + '">' +
                '<div class="item-code">' + escapeHtml(m.code) + '</div>' +
                '<div class="item-material">' + escapeHtml(m.material) + ' - ' + escapeHtml(m.container) + '</div>' +
                '<div class="item-stock"><span class="stock-badge ' + stockCls + '">' + m.stock + '</span></div>' +
            '</div>';
        }
        searchResults.innerHTML = html;
        searchResults.classList.remove('d-none');
    });

    // Click on search result
    searchResults.addEventListener('click', function(e) {
        var searchItem = e.target.closest('.search-item');
        if (!searchItem) return;

        var code = searchItem.dataset.code;
        selectSellItem(code);
    });

    // Hide search results when clicking outside
    document.addEventListener('click', function(e) {
        if (!e.target.closest('#sellCodeInput') && !e.target.closest('#sellSearchResults')) {
            searchResults.classList.add('d-none');
        }
    });
}

/**
 * Select an item for selling
 * @param {string} code - Finish code to select
 */
function selectSellItem(code) {
    var item = null;
    for (var i = 0; i < inventory.length; i++) {
        if (inventory[i].code.toLowerCase() === code.toLowerCase()) {
            item = inventory[i];
            break;
        }
    }

    if (!item) return;

    sellSelectedItem = item;

    // Fill in the code input
    document.getElementById('sellCodeInput').value = item.code;

    // Show preview
    document.getElementById('sellMaterialName').textContent = item.material;
    document.getElementById('sellContainerName').textContent = item.container;
    var stockEl = document.getElementById('sellCurrentStock');
    stockEl.textContent = item.stock;
    stockEl.className = 'fw-bold stock-badge ' + getStockClass(item.stock);
    document.getElementById('sellPreview').classList.remove('d-none');

    // Enable sell button
    document.getElementById('sellBtn').disabled = false;

    // Hide search results
    document.getElementById('sellSearchResults').classList.add('d-none');

    // Set max quantity
    document.getElementById('sellQtyInput').max = item.stock;
}

/**
 * Sell/Reduce stock for selected item
 * @param {Event} event - Form submit event
 * @returns {boolean} false
 */
function sellRecord(event) {
    event.preventDefault();

    var alertDiv = document.getElementById('sellAlert');
    var qty = parseInt(document.getElementById('sellQtyInput').value);

    if (!sellSelectedItem) {
        alertDiv.className = 'alert alert-glass-warning';
        alertDiv.textContent = 'Please search and select an item first.';
        alertDiv.classList.remove('d-none');
        return false;
    }

    // Validation: quantity
    if (isNaN(qty) || qty <= 0) {
        alertDiv.className = 'alert alert-glass-warning';
        alertDiv.textContent = 'Please enter a valid quantity.';
        alertDiv.classList.remove('d-none');
        return false;
    }

    // Validation: stock check
    if (qty > sellSelectedItem.stock) {
        alertDiv.className = 'alert alert-glass-danger';
        alertDiv.textContent = 'Cannot sell ' + qty + ' sheets. Only ' + sellSelectedItem.stock + ' available.';
        alertDiv.classList.remove('d-none');
        return false;
    }

    // Find item in inventory and reduce stock
    for (var i = 0; i < inventory.length; i++) {
        if (inventory[i].code === sellSelectedItem.code &&
            inventory[i].serial === sellSelectedItem.serial) {
            inventory[i].stock -= qty;
            sellSelectedItem = inventory[i];
            break;
        }
    }

    saveCurrentInventory();
    applyFilters();
    renderDashboard();
    renderContainers();

    // Show success
    alertDiv.className = 'alert alert-glass-success';
    alertDiv.textContent = qty + ' sheet(s) sold from ' + sellSelectedItem.code + '. Remaining: ' + sellSelectedItem.stock;
    alertDiv.classList.remove('d-none');

    // Update preview stock display
    var stockEl = document.getElementById('sellCurrentStock');
    stockEl.textContent = sellSelectedItem.stock;
    stockEl.className = 'fw-bold stock-badge ' + getStockClass(sellSelectedItem.stock);

    // Reset quantity input
    document.getElementById('sellQtyInput').value = '';

    // Auto-hide alert
    setTimeout(function() {
        alertDiv.classList.add('d-none');
    }, 3000);

    showToast(qty + ' sheet(s) sold successfully', 'success');

    return false;
}

/**
 * Reset the sell form
 */
function resetSellForm() {
    document.getElementById('sellItemForm').reset();
    document.getElementById('sellAlert').classList.add('d-none');
    document.getElementById('sellPreview').classList.add('d-none');
    document.getElementById('sellSearchResults').classList.add('d-none');
    document.getElementById('sellBtn').disabled = true;
    sellSelectedItem = null;
}

// ============================================
// FORM HELPERS
// ============================================

/**
 * Reset the add item form
 */
function resetForm() {
    document.getElementById('addItemForm').reset();
    document.getElementById('formAlert').classList.add('d-none');
    updateSerialNumber();
}

/**
 * Update the auto-generated serial number field
 */
function updateSerialNumber() {
    var nextSerial = 1;
    if (inventory.length > 0) {
        var maxSerial = 0;
        for (var i = 0; i < inventory.length; i++) {
            if (inventory[i].serial > maxSerial) {
                maxSerial = inventory[i].serial;
            }
        }
        nextSerial = maxSerial + 1;
    }
    document.getElementById('serialInput').value = nextSerial;
}

// ============================================
// CSV IMPORT / EXPORT
// ============================================

/**
 * Trigger CSV file import
 */
function importCSV() {
    if (!confirm('Import CSV data? This will add records to the current inventory.')) return;
    document.getElementById('csvFileInput').click();
}

/**
 * Handle the file import
 * @param {Event} event - File input change event
 */
function handleFileImport(event) {
    var file = event.target.files[0];
    if (!file) return;

    // Validate file type
    if (!file.name.endsWith('.csv')) {
        showToast('Please select a valid CSV file', 'error');
        return;
    }

    var reader = new FileReader();
    reader.onload = function(e) {
        try {
            var csvText = e.target.result;
            inventory = parseCSV(csvText);
            filteredInventory = inventory.slice();
            saveCurrentInventory();
            renderAll();
            showToast('CSV imported successfully! ' + inventory.length + ' records loaded.', 'success');
        } catch (err) {
            showToast('Error parsing CSV file', 'error');
            console.error(err);
        }
    };
    reader.readAsText(file);

    // Reset file input so same file can be re-imported
    event.target.value = '';
}

/**
 * Export inventory to CSV file (uses current sorted/filtered order)
 */
function exportCSV() {
    // Use filteredInventory (respects current sort/filter/search)
    var dataToExport = filteredInventory.length > 0 ? filteredInventory : inventory;

    if (dataToExport.length === 0) {
        showToast('No inventory to export', 'warning');
        return;
    }

    var csvContent = 'serial,material,code,stock,container\n';

    for (var i = 0; i < dataToExport.length; i++) {
        var item = dataToExport[i];
        csvContent += item.serial + ',' +
                      '"' + item.material.replace(/"/g, '""') + '",' +
                      '"' + item.code.replace(/"/g, '""') + '",' +
                      item.stock + ',' +
                      '"' + item.container.replace(/"/g, '""') + '"\n';
    }

    // Create and trigger download
    var blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    var link = document.createElement('a');
    var url = URL.createObjectURL(blob);

    link.setAttribute('href', url);
    link.setAttribute('download', 'inventory_' + getDateString() + '.csv');
    link.style.display = 'none';

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(url);
    showToast('CSV exported successfully!', 'success');
}

/**
 * Reset entire inventory
 */
function resetInventory() {
    if (!confirm('Are you sure you want to reset the entire inventory? This cannot be undone.')) {
        return;
    }

    inventory = [];
    filteredInventory = [];
    saveCurrentInventory();
    renderAll();
    showToast('Inventory has been reset', 'warning');
}

// ============================================
// UTILITY FUNCTIONS
// ============================================

/**
 * Escape HTML to prevent XSS
 * @param {string} text - Raw text
 * @returns {string} Escaped text
 */
function escapeHtml(text) {
    var div = document.createElement('div');
    div.appendChild(document.createTextNode(text));
    return div.innerHTML;
}

/**
 * Debounce function to limit execution rate
 * @param {Function} func - Function to debounce
 * @param {number} wait - Delay in ms
 * @returns {Function} Debounced function
 */
function debounce(func, wait) {
    var timeout;
    return function() {
        var context = this;
        var args = arguments;
        clearTimeout(timeout);
        timeout = setTimeout(function() {
            func.apply(context, args);
        }, wait);
    };
}

/**
 * Get formatted date string for filenames
 * @returns {string} Date string YYYY-MM-DD
 */
function getDateString() {
    var d = new Date();
    return d.getFullYear() + '-' +
           String(d.getMonth() + 1).padStart(2, '0') + '-' +
           String(d.getDate()).padStart(2, '0');
}

/**
 * Show a toast notification
 * @param {string} message - Toast message
 * @param {string} type - Toast type: 'success', 'error', 'warning'
 */
function showToast(message, type) {
    // Create toast container if it doesn't exist
    var container = document.querySelector('.toast-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'toast-container';
        document.body.appendChild(container);
    }

    var toast = document.createElement('div');
    toast.className = 'toast-glass toast-' + (type || 'success');

    var icon = type === 'error' ? 'bi-x-circle' :
               type === 'warning' ? 'bi-exclamation-triangle' :
               'bi-check-circle';

    toast.innerHTML = '<i class="bi ' + icon + ' me-2"></i>' + message;
    container.appendChild(toast);

    // Remove after 3 seconds
    setTimeout(function() {
        if (toast.parentNode) {
            toast.parentNode.removeChild(toast);
        }
    }, 3000);
}

// ============================================
// DYNAMIC DROPDOWN (+ BUTTON)
// ============================================

var DROPDOWN_STORAGE_KEY = 'ramdhan_dynamic_items';

/**
 * Load dynamic dropdown items from localStorage
 * @returns {Array} Array of item strings
 */
function loadDropdownItems() {
    try {
        var data = localStorage.getItem(DROPDOWN_STORAGE_KEY);
        return data ? JSON.parse(data) : [];
    } catch (e) {
        return [];
    }
}

/**
 * Save dynamic dropdown items to localStorage
 * @param {Array} items - Array of item strings
 */
function saveDropdownItems(items) {
    localStorage.setItem(DROPDOWN_STORAGE_KEY, JSON.stringify(items));
}

/**
 * Render the dynamic dropdown items
 */
function renderDropdownItems() {
    var container = document.getElementById('dynamicDropdownItems');
    var items = loadDropdownItems();

    if (items.length === 0) {
        container.innerHTML = '<div class="dropdown-empty-msg">No items yet</div>';
        return;
    }

    var html = '';
    for (var i = 0; i < items.length; i++) {
        html += '<div class="dropdown-item-custom" onclick="handleDropdownItemClick(\'' + items[i].replace(/'/g, "\\'") + '\')">' +
                    '<span class="item-label">' + escapeHtml(items[i]) + '</span>' +
                    '<button class="btn-remove-item" onclick="event.stopPropagation(); removeDropdownItem(' + i + ')" title="Remove">' +
                        '<i class="bi bi-x"></i>' +
                    '</button>' +
                '</div>';
    }
    container.innerHTML = html;
}

/**
 * Add a new item to the dropdown
 */
function addDropdownItem() {
    var input = document.getElementById('newDropdownItemInput');
    var value = input.value.trim();

    if (!value) return;

    var items = loadDropdownItems();

    // Check for exact duplicate in current list
    var exists = false;
    for (var i = 0; i < items.length; i++) {
        if (items[i].toLowerCase() === value.toLowerCase()) {
            exists = true;
            break;
        }
    }

    if (exists) {
        // Already in the list, just switch to it
        handleDropdownItemClick(value);
        input.value = '';
        return;
    }

    items.push(value);
    saveDropdownItems(items);
    renderDropdownItems();
    input.value = '';
    input.focus();
    showToast('"' + value + '" added', 'success');

    // Auto-open the new inventory and close dropdown
    closePlusDropdown();
    createSubInventory(value);
}

/**
 * Close the + dropdown
 */
function closePlusDropdown() {
    var bsDropdown = bootstrap.Dropdown.getInstance(document.getElementById('plusDropdownBtn'));
    if (bsDropdown) bsDropdown.hide();
}

/**
 * Remove an item from the dropdown
 * @param {number} index - Index of item to remove
 */
function removeDropdownItem(index) {
    var items = loadDropdownItems();
    var name = items[index];
    if (!confirm('Remove "' + name + '"?')) return;
    items.splice(index, 1);
    saveDropdownItems(items);
    renderDropdownItems();
    showToast('"' + name + '" removed', 'success');
}

/**
 * Handle click on a dropdown item - opens/creates sub-inventory
 * @param {string} value - The item value (sub-inventory name)
 */
function handleDropdownItemClick(value) {
    // Close the dropdown
    var bsDropdown = bootstrap.Dropdown.getInstance(document.getElementById('plusDropdownBtn'));
    if (bsDropdown) bsDropdown.hide();

    // Create or switch to the sub-inventory
    createSubInventory(value);
}

/**
 * Handle Enter key in the add item input
 */
function setupDropdownListeners() {
    var input = document.getElementById('newDropdownItemInput');
    if (input) {
        input.addEventListener('keydown', function(e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                addDropdownItem();
            }
            // Stop propagation so navbar toggler doesn't interfere
            e.stopPropagation();
        });

        // Prevent dropdown from closing when clicking inside the input
        input.addEventListener('click', function(e) {
            e.stopPropagation();
        });
    }

    // Prevent dropdown from closing when clicking on items inside it
    var dropdown = document.getElementById('plusDropdown');
    if (dropdown) {
        dropdown.addEventListener('click', function(e) {
            e.stopPropagation();
        });
    }

    // Close dropdown when clicking outside
    document.addEventListener('click', function(e) {
        var plusBtn = document.getElementById('plusDropdownBtn');
        var plusDrop = document.getElementById('plusDropdown');
        if (plusDrop && plusDrop.classList.contains('show') && !plusBtn.contains(e.target) && !plusDrop.contains(e.target)) {
            var bsDropdown = bootstrap.Dropdown.getInstance(plusBtn);
            if (bsDropdown) bsDropdown.hide();
        }
    });

    // Render items on load
    renderDropdownItems();
}

// ============================================
// GLOBAL SEARCH (ALL INVENTORIES)
// ============================================

var globalSearchModal = null;
var globalSearchTimeout = null;

/**
 * Open the global search modal
 */
function openGlobalSearch() {
    if (!globalSearchModal) {
        globalSearchModal = new bootstrap.Modal(document.getElementById('globalSearchModal'));
    }
    globalSearchModal.show();

    var input = document.getElementById('globalSearchInput');
    input.value = '';
    document.getElementById('globalSearchResults').innerHTML = '<div class="text-center text-muted py-4">Type to search across all inventories...</div>';

    setTimeout(function() { input.focus(); }, 300);
}

/**
 * Run global search across main + all sub-inventories
 */
function runGlobalSearch() {
    var query = document.getElementById('globalSearchInput').value.trim().toLowerCase();
    var resultsDiv = document.getElementById('globalSearchResults');

    if (!query) {
        resultsDiv.innerHTML = '<div class="text-center text-muted py-4">Type to search across all inventories...</div>';
        return;
    }

    var results = [];

    // Search main inventory
    for (var i = 0; i < inventory.length; i++) {
        var item = inventory[i];
        if (matchesQuery(item, query)) {
            results.push({
                item: item,
                inventoryName: 'Main Inventory',
                isMain: true
            });
        }
    }

    // Search all sub-inventories
    var names = getSubInventoryNames();
    for (var n = 0; n < names.length; n++) {
        var subItems = subInventories[names[n]] || [];
        for (var j = 0; j < subItems.length; j++) {
            if (matchesQuery(subItems[j], query)) {
                results.push({
                    item: subItems[j],
                    inventoryName: names[n] + ' Inventory',
                    isMain: false
                });
            }
        }
    }

    if (results.length === 0) {
        resultsDiv.innerHTML = '<div class="global-search-no-results"><i class="bi bi-search display-6 d-block mb-2"></i>No results found for "' + escapeHtml(query) + '"</div>';
        return;
    }

    var html = '<div class="mb-2 text-muted" style="font-size:0.8rem;">' + results.length + ' result(s) found</div>';
    for (var k = 0; k < results.length; k++) {
        var r = results[k];
        var stockClass = r.item.stock === 0 ? 'stock-out' : r.item.stock <= 5 ? 'stock-low' : 'stock-ok';
        var badgeClass = r.isMain ? 'badge-main' : '';
        html += '<div class="global-search-item">' +
                    '<div class="item-info">' +
                        '<div class="item-material">' + escapeHtml(r.item.material) + '</div>' +
                        '<div class="item-code">' + escapeHtml(r.item.code) + ' &middot; ' + escapeHtml(r.item.container) + '</div>' +
                    '</div>' +
                    '<span class="item-stock stock-badge ' + stockClass + '">' + r.item.stock + '</span>' +
                    '<span class="item-inv-badge ' + badgeClass + '">' + escapeHtml(r.inventoryName) + '</span>' +
                '</div>';
    }
    resultsDiv.innerHTML = html;
}

/**
 * Check if an item matches the search query
 * @param {Object} item - Inventory item
 * @param {string} query - Lowercase search string
 * @returns {boolean}
 */
function matchesQuery(item, query) {
    return (item.material && item.material.toLowerCase().indexOf(query) !== -1) ||
           (item.code && item.code.toLowerCase().indexOf(query) !== -1) ||
           (item.container && item.container.toLowerCase().indexOf(query) !== -1);
}

// ============================================
// BILL / ACCOUNT STATEMENT (from bill.html)
// ============================================
var credits = [];
var debits  = [];
var nextId  = 1;

// ---------- BILL ID & SAVED BILLS (localStorage) ----------
const BILLS_KEY      = 'rs_saved_bills';
const BILL_COUNT_KEY = 'rs_bill_counter';
var currentBillId = null;

function loadSavedBills() {
    try { return JSON.parse(localStorage.getItem(BILLS_KEY)) || {}; }
    catch (e) { return {}; }
}
function saveBills(bills) {
    try { localStorage.setItem(BILLS_KEY, JSON.stringify(bills)); } catch (e) {}
}
function nextBillId() {
    var c = parseInt(localStorage.getItem(BILL_COUNT_KEY) || '0', 10) + 1;
    localStorage.setItem(BILL_COUNT_KEY, String(c));
    return 'RS-' + String(c).padStart(4, '0');
}
function refreshSavedBills() {
    var bills = loadSavedBills();
    var sel = document.getElementById('savedBillsSelect');
    if (!sel) return;
    var ids = Object.keys(bills).sort().reverse();
    sel.innerHTML = '<option value="">-- Select Saved Bill --</option>' +
      ids.map(id => '<option value="' + id + '">' + id + ' - ' +
        esc((bills[id].customer || 'No Name').slice(0, 30)) + '</option>').join('');
}
function loadSelectedBill(id) {
    if (!id) return;
    document.getElementById('loadBillIdInput').value = id;
    loadBillById();
}
function saveCurrentBill() {
    if (!currentBillId) return;
    var bills = loadSavedBills();
    bills[currentBillId] = {
        customer: document.getElementById('customerName').value.trim(),
        openingBalance: parseFloat(document.getElementById('openingBalance').value) || 0,
        credits: credits.slice(),
        debits: debits.slice(),
        updatedAt: new Date().toISOString()
    };
    saveBills(bills);
    refreshSavedBills();
}
function loadBillById() {
    var id = document.getElementById('loadBillIdInput').value.trim();
    if (!id && document.getElementById('savedBillsSelect').value) {
        id = document.getElementById('savedBillsSelect').value;
    }
    if (!id) { alert('Enter a Bill ID'); return; }

    id = id.toUpperCase().replace(/^RS-?/, '');
    var num = parseInt(id, 10);
    if (isNaN(num)) { alert('Invalid Bill ID'); return; }
    var key = 'RS-' + String(num).padStart(4, '0');

    var bills = loadSavedBills();
    var found = bills[key];
    if (!found) { alert('Bill not found: ' + key); return; }

    currentBillId = key;
    document.getElementById('customerName').value = found.customer || '';
    document.getElementById('openingBalance').value = found.openingBalance || 0;
    credits = (found.credits || []).slice();
    debits  = (found.debits  || []).slice();
    nextId = 1;
    credits.forEach(c => c.id = nextId++);
    debits.forEach(d => d.id = nextId++);
    renderLists();
    document.getElementById('billIdDisplay').value = key;
    document.getElementById('loadBillIdInput').value = key;
    document.getElementById('savedBillsSelect').value = key;
    generateStatement();
}
function newBill() {
    currentBillId = null;
    credits = [];
    debits = [];
    document.getElementById('customerName').value = '';
    document.getElementById('openingBalance').value = '0';
    document.getElementById('crAmount').value = '';
    document.getElementById('drItem').value = '';
    document.getElementById('drRate').value = '';
    document.getElementById('drQty').value = '';
    document.getElementById('billIdDisplay').value = '(auto)';
    document.getElementById('loadBillIdInput').value = '';
    document.getElementById('savedBillsSelect').value = '';
    renderLists();
    var wrap = document.getElementById('statement-wrapper');
    wrap.classList.remove('show');
    document.getElementById('btn-print').style.display = 'none';
}

// ---------- CALC DEBIT AMOUNT ----------
function calcDebit() {
    var rate = parseFloat(document.getElementById('drRate').value) || 0;
    var qty  = parseFloat(document.getElementById('drQty').value) || 0;
    var amt  = rate * qty;
    document.getElementById('drAmountDisplay').textContent = fmtAmt(amt);
    return amt;
}

// ---------- ADD CREDIT ----------
function addCredit() {
    var date = document.getElementById('crDate').value;
    var mode = document.getElementById('crMode').value;
    var amount = parseFloat(document.getElementById('crAmount').value) || 0;

    if (!date) { alert('Please enter Date'); return; }
    if (amount <= 0) { alert('Please enter Amount'); return; }

    credits.push({ id: nextId++, date, mode, amount });
    document.getElementById('crAmount').value = '';
    renderLists();
}

// ---------- ADD DEBIT ----------
function addDebit() {
    var date = document.getElementById('drDate').value;
    var item = document.getElementById('drItem').value.trim();
    var rate = parseFloat(document.getElementById('drRate').value) || 0;
    var qty  = parseFloat(document.getElementById('drQty').value) || 0;
    var amount = rate * qty;

    if (!date) { alert('Please enter Date'); return; }
    if (!item) { alert('Please enter Item Name'); return; }
    if (rate <= 0 || qty <= 0) { alert('Rate and Qty must be greater than 0'); return; }

    debits.push({ id: nextId++, date, item, rate, qty, amount });
    document.getElementById('drItem').value = '';
    document.getElementById('drRate').value = '';
    document.getElementById('drQty').value = '';
    document.getElementById('drAmountDisplay').textContent = '0.00';
    renderLists();
}

function removeCredit(id) {
    credits = credits.filter(e => e.id !== id);
    renderLists();
}
function removeDebit(id) {
    debits = debits.filter(e => e.id !== id);
    renderLists();
}

function renderLists() {
    document.getElementById('creditList').innerHTML = credits.map(e => `
      <div class="entry-item editable">
        <input type="date"    class="ed" value="${e.date}" title="Date" onchange="updCr(${e.id},'date',this.value)">
        <select class="ed" title="Payment Mode" onchange="updCr(${e.id},'mode',this.value)">${creditModeOptions(e.mode)}</select>
        <input type="number"  class="ed" value="${e.amount}" step="0.01" min="0" title="Amount" placeholder="Amount" onchange="updCr(${e.id},'amount',this.value)">
        <button class="danger" title="Remove entry" onclick="removeCredit(${e.id})">×</button>
      </div>`).join('');

    document.getElementById('debitList').innerHTML = debits.map(e => `
      <div class="entry-item editable">
        <div class="ed-row">
          <input type="date"   class="ed" value="${e.date}" title="Date" onchange="updDr(${e.id},'date',this.value)">
          <input type="text"   class="ed" value="${esc(e.item)}" title="Item Name" placeholder="Item" onchange="updDr(${e.id},'item',this.value)">
        </div>
        <div class="ed-row">
          <input type="number" class="ed" value="${e.rate}" step="0.01" min="0" title="Rate" placeholder="Rate" onchange="updDr(${e.id},'rate',this.value)">
          <input type="number" class="ed" value="${e.qty}" step="0.001" min="0" title="Qty" placeholder="Qty" onchange="updDr(${e.id},'qty',this.value)">
          <span class="amt" id="drAmt_${e.id}">${fmtAmt(e.amount)}</span>
          <button class="danger" title="Remove entry" onclick="removeDebit(${e.id})">×</button>
        </div>
      </div>`).join('');
}

function creditModeOptions(sel) {
    return ['GPay', 'Cash'].map(m =>
      '<option value="' + m + '"' + (m === sel ? ' selected' : '') + '>' + m + '</option>'
    ).join('');
}

function updCr(id, field, value) {
    var e = credits.find(x => x.id === id);
    if (!e) return;
    e[field] = (field === 'amount') ? (parseFloat(value) || 0) : value;
}

function updDr(id, field, value) {
    var e = debits.find(x => x.id === id);
    if (!e) return;
    if (field === 'rate' || field === 'qty') {
        e[field] = parseFloat(value) || 0;
        e.amount = e.rate * e.qty;
        var el = document.getElementById('drAmt_' + id);
        if (el) el.textContent = fmtAmt(e.amount);
    } else {
        e[field] = value;
    }
}

// ---------- HELPERS ----------
function fmtAmt(n) {
    return Number(n).toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}
function fmtDate(iso) {
    if (!iso) return '';
    var parts = iso.split('-');
    return parts[2] + '/' + parts[1] + '/' + parts[0];
}
function fmtQty(q) {
    return Number(q).toLocaleString('en-IN', {
        minimumFractionDigits: 3,
        maximumFractionDigits: 3
    });
}
function getPeriod() {
    var dates = credits.concat(debits).map(e => e.date).filter(Boolean).sort();
    if (dates.length === 0) {
        var t = new Date();
        var f = new Date(t.getFullYear(), t.getMonth(), 1);
        var l = new Date(t.getFullYear(), t.getMonth() + 1, 0);
        return {
            from: fmtDate(f.toISOString().slice(0, 10)),
            to:   fmtDate(l.toISOString().slice(0, 10))
        };
    }
    return { from: fmtDate(dates[0]), to: fmtDate(dates[dates.length - 1]) };
}
function esc(t) {
    return String(t)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
}

// ---------- RENDER ENTRIES ----------
function renderCreditEntry(e) {
    return `<div class="entry-block">
      <div class="top-line">
        <span class="amt">${fmtAmt(e.amount)}</span>
        <span class="main-desc">${fmtDate(e.date)} ${esc(e.mode)}</span>
      </div>
    </div>`;
}

function renderDebitEntry(e) {
    return `<div class="entry-block">
      <div class="top-line">
        <span class="amt">${fmtAmt(e.amount)}</span>
        <span class="main-desc">${fmtDate(e.date)} Sale</span>
      </div>
      <div class="sub">${esc(e.item)}</div>
      <div class="sub">Qty : ${fmtQty(e.qty)} &nbsp;&nbsp; Rate : ${fmtAmt(e.rate)}</div>
    </div>`;
}

// ---------- GENERATE ----------
function generateStatement() {
    var customer = document.getElementById('customerName').value.trim() || 'CUSTOMER';
    var opening  = parseFloat(document.getElementById('openingBalance').value) || 0;

    if (!currentBillId) {
        currentBillId = nextBillId();
        document.getElementById('billIdDisplay').value = currentBillId;
        document.getElementById('loadBillIdInput').value = currentBillId;
    }
    var billLabel = currentBillId || '';

    var sortedCr = credits.slice().sort((a,b) => a.date.localeCompare(b.date));
    var sortedDr = debits.slice().sort((a,b) => a.date.localeCompare(b.date));

    var totalCr = sortedCr.reduce((s,e) => s + e.amount, 0);
    var totalDr = sortedDr.reduce((s,e) => s + e.amount, 0);
    var closing = opening + totalDr - totalCr;

    var period = getPeriod();
    var PER_PAGE = 10;
    var maxEntries = Math.max(sortedCr.length, sortedDr.length, 1);
    var totalPages = Math.max(1, Math.ceil(maxEntries / PER_PAGE));

    var html = '';
    var crPtr = 0, drPtr = 0;
    var runCr = 0, runDr = 0;

    for (var p = 0; p < totalPages; p++) {
        var isFirst = (p === 0);
        var isLast  = (p === totalPages - 1);
        var pageNo  = p + 1;

        var leftHtml  = '';
        var rightHtml = '';
        var pageCr = 0, pageDr = 0;

        if (isFirst) {
            if (opening > 0) {
                rightHtml += `
                  <div class="entry-block">
                    <div class="top-line">
                      <span class="amt">${fmtAmt(opening)}</span>
                      <span class="main-desc">DB Opening Balance</span>
                    </div>
                  </div>`;
                pageDr += opening;
            }
        } else {
            leftHtml += `
              <div class="entry-block">
                <div class="top-line">
                  <span class="amt">${fmtAmt(runCr)}</span>
                  <span class="main-desc">B/F -> From Page ${p}</span>
                </div>
              </div>`;
            rightHtml += `
              <div class="entry-block">
                <div class="top-line">
                  <span class="amt">${fmtAmt(runDr)}</span>
                  <span class="main-desc">B/F -> From Page ${p}</span>
                </div>
              </div>`;
            pageCr += runCr;
            pageDr += runDr;
        }

        var crEnd = Math.min(crPtr + PER_PAGE, sortedCr.length);
        var drEnd = Math.min(drPtr + PER_PAGE, sortedDr.length);

        for (var i = crPtr; i < crEnd; i++) {
            leftHtml += renderCreditEntry(sortedCr[i]);
            pageCr   += sortedCr[i].amount;
        }
        for (var j = drPtr; j < drEnd; j++) {
            rightHtml += renderDebitEntry(sortedDr[j]);
            pageDr    += sortedDr[j].amount;
        }
        crPtr = crEnd;
        drPtr = drEnd;
        runCr = pageCr;
        runDr = pageDr;

        var leftFooter = '', rightFooter = '';

        if (!isLast) {
            leftFooter = `
              <div class="balance-block">
                <div class="single-line"></div>
                <div class="cf-line">
                  <span class="amt">${fmtAmt(pageCr)}</span>
                  <span>C/F -> On Page ${pageNo + 1}</span>
                </div>
              </div>`;
            rightFooter = `
              <div class="balance-block">
                <div class="single-line"></div>
                <div class="cf-line">
                  <span class="amt">${fmtAmt(pageDr)}</span>
                  <span>C/F -> On Page ${pageNo + 1}</span>
                </div>
              </div>`;
        } else {
            if (closing >= 0) {
                leftFooter = `
                  <div class="balance-block">
                    <div class="single-line"></div>
                    <div class="closing-line">
                      <span class="amt">${fmtAmt(closing)}</span>
                      <span>DB Closing Balance</span>
                    </div>
                    <div class="double-underline"></div>
                    <div class="cf-line">
                      <span class="amt">${fmtAmt(pageCr + closing)}</span>
                      <span></span>
                    </div>
                  </div>`;
                rightFooter = `
                  <div class="balance-block">
                    <div class="single-line"></div>
                    <div style="height:18px"></div>
                    <div class="double-underline"></div>
                    <div class="cf-line">
                      <span class="amt">${fmtAmt(pageDr)}</span>
                      <span></span>
                    </div>
                  </div>`;
            } else {
                rightFooter = `
                  <div class="balance-block">
                    <div class="single-line"></div>
                    <div class="closing-line">
                      <span class="amt">${fmtAmt(Math.abs(closing))}</span>
                      <span>CR Closing Balance</span>
                    </div>
                    <div class="double-underline"></div>
                    <div class="cf-line">
                      <span class="amt">${fmtAmt(pageDr + Math.abs(closing))}</span>
                      <span></span>
                    </div>
                  </div>`;
                leftFooter = `
                  <div class="balance-block">
                    <div class="single-line"></div>
                    <div style="height:18px"></div>
                    <div class="double-underline"></div>
                    <div class="cf-line">
                      <span class="amt">${fmtAmt(pageCr)}</span>
                      <span></span>
                    </div>
                  </div>`;
            }
        }

        html += `
          <div class="statement-page">
            <div class="stmt-header">
              <div class="company">R S</div>
              <div class="address">
                Kalwa Chowk, Near Ice Factory, Jawahar Road,<br>
                Jawahar Road - 362001 &nbsp;&nbsp; Mo. +91 99243 25790
              </div>
            </div>

            <div class="stmt-meta">
                <div class="title">Account Statement For ${esc(customer)}</div>
                <div class="page-no">Page : ${pageNo}</div>
              </div>
              <div class="period-line">From ${period.from} To ${period.to} &nbsp;&nbsp;|&nbsp;&nbsp; Bill ID : ${esc(billLabel)}</div>

            <table class="ledger-table">
              <thead>
                <tr>
                  <th class="credit-h">Credit Particulars</th>
                  <th class="debit-h">Debit Particulars</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td class="credit-col">
                    ${leftHtml}
                    ${leftFooter}
                  </td>
                  <td class="debit-col">
                    ${rightHtml}
                    ${rightFooter}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>`;
    }

    var wrap = document.getElementById('statement-wrapper');
    wrap.innerHTML = html;
    wrap.classList.add('show');
    document.getElementById('btn-print').style.display = 'inline-block';
    wrap.scrollIntoView({ behavior: 'smooth' });
    saveCurrentBill();
}

// ---------- OPEN BILL MODAL (button) ----------
function openBillModal() {
    if (currentBillId === undefined) {
        var todayStr = new Date().toISOString().slice(0, 10);
        document.getElementById('crDate').value = todayStr;
        document.getElementById('drDate').value = todayStr;
        refreshSavedBills();
    }
    var modalEl = document.getElementById('billModal');
    var modal = bootstrap.Modal.getInstance(modalEl);
    if (!modal) modal = new bootstrap.Modal(modalEl);
    modal.show();
}

// ---------- INIT ----------
(function initBillReader() {
    if (document.getElementById('crDate')) {
        var todayStr = new Date().toISOString().slice(0, 10);
        document.getElementById('crDate').value = todayStr;
        document.getElementById('drDate').value = todayStr;
        refreshSavedBills();
    }
})();
