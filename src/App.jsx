import React, { useState, useEffect, useRef } from 'react';
import Papa from 'papaparse';
import { createChart, CandlestickSeries, LineSeries, createSeriesMarkers } from 'lightweight-charts';
import { createClient } from '@supabase/supabase-js';

// Initialize Supabase connection
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);

// Shared Master Color Palette for Trade Cycles
const CYCLE_COLORS = [
  { bg: '#e3f2fd', border: '#1976d2' }, 
  { bg: '#f3e5f5', border: '#7b1fa2' }, 
  { bg: '#fff3e0', border: '#f57c00' }, 
  { bg: '#e8f5e9', border: '#388e3c' }, 
  { bg: '#ffebee', border: '#d32f2f' }, 
  { bg: '#e0f7fa', border: '#0097a7' }, 
];

// --- Operational News Filter & Outlook Analysis ---
const FINANCIAL_JARGON = [
  'stock', 'share', 'price target', 'buy', 'sell', 'hold', 'rating', 'analyst', 
  'downgrade', 'upgrade', 'wall street', 'dividend', 'investor', 'bull', 'bear', 
  'nasdaq', 'nyse', 'chart', 'trade', 'technical', 'outperform', 'underperform', 
  'yield', 'earnings estimate', 'zacks', 'motley fool', 'price objective', 'equities'
];

function filterOperationalNews(newsItems) {
  return newsItems.filter(item => {
    const text = (item.title + " " + (item.description || "")).toLowerCase();
    const hasFinancialJargon = FINANCIAL_JARGON.some(term => text.includes(term));
    return !hasFinancialJargon;
  });
}

function generateOutlookAnalysis(ticker, newsItems) {
  if (!newsItems || newsItems.length === 0) {
    return `We couldn't find recent operational or product-specific news for ${ticker}. The current news cycle appears to be dominated by financial performance reporting or market speculation, which our engine has intentionally filtered out to give you a clear view of business operations.`;
  }

  let analysis = `Based on recent operational news, ${ticker}'s near-term fundamental outlook is driven by several key developments. `;
  const textCorpus = newsItems.map(n => n.title.toLowerCase()).join(" ");
  let themes = [];
  
  if (textCorpus.includes('launch') || textCorpus.includes('release') || textCorpus.includes('new product') || textCorpus.includes('announce')) themes.push("rolling out new products and services");
  if (textCorpus.includes('partner') || textCorpus.includes('collaborat') || textCorpus.includes('deal') || textCorpus.includes('pact') || textCorpus.includes('join forces')) themes.push("forging strategic partnerships");
  if (textCorpus.includes('acquir') || textCorpus.includes('buyout') || textCorpus.includes('merger')) themes.push("expanding through M&A activity");
  if (textCorpus.includes('sue') || textCorpus.includes('lawsuit') || textCorpus.includes('court') || textCorpus.includes('probe') || textCorpus.includes('investigat')) themes.push("navigating active legal or regulatory challenges");
  if (textCorpus.includes('layoff') || textCorpus.includes('cut') || textCorpus.includes('restructur') || textCorpus.includes('resign') || textCorpus.includes('ceo')) themes.push("undergoing internal restructuring or leadership changes");
  if (textCorpus.includes('compet') || textCorpus.includes('rival') || textCorpus.includes('vs')) themes.push("facing active shifts in its competitive landscape");
  if (textCorpus.includes('patent') || textCorpus.includes('trial') || textCorpus.includes('fda') || textCorpus.includes('r&d')) themes.push("advancing key R&D initiatives");

  if (themes.length > 0) analysis += `The company's management is currently focused on ${themes.join(", and ")}. `;
  else analysis += `The company is maintaining its core operational trajectory without major structural shifts in the recent news cycle. `;

  analysis += `Overall, the focus remains firmly on executing fundamental business operations and product roadmap delivery rather than immediate market fluctuations.`;
  return analysis;
}

function getEasternDateString() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

function calculateSMA(candleData, period) {
  const smaData = [];
  for (let i = period - 1; i < candleData.length; i++) {
    let sum = 0;
    for (let j = 0; j < period; j++) {
      sum += candleData[i - j].close;
    }
    smaData.push({
      time: candleData[i].time,
      value: sum / period
    });
  }
  return smaData;
}

function calculateEMA(candleData, period) {
  if (candleData.length < period) return [];
  const emaData = [];
  const k = 2 / (period + 1);

  // Seed the first EMA value with the simple average of the first `period` closes
  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += candleData[i].close;
  }
  let prevEMA = sum / period;
  emaData.push({ time: candleData[period - 1].time, value: prevEMA });

  for (let i = period; i < candleData.length; i++) {
    const currentEMA = (candleData[i].close - prevEMA) * k + prevEMA;
    emaData.push({ time: candleData[i].time, value: currentEMA });
    prevEMA = currentEMA;
  }
  return emaData;
}

// ------------------------------------------------

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState(false);

  // --- Portfolio & Settings State ---
  const [portfolios, setPortfolios] = useState(['Default']);
  const [selectedPortfolio, setSelectedPortfolio] = useState('Default');
  const [entryMethods, setEntryMethods] = useState([]);
  const [feedbacks, setFeedbacks] = useState([]);

  // --- Trade Data State ---
  const [trades, setTrades] = useState([]);
  const [analyzedTrades, setAnalyzedTrades] = useState([]);
  const [selectedTicker, setSelectedTicker] = useState(null);
  const [tickerStats, setTickerStats] = useState({}); 
  const [monthlyStats, setMonthlyStats] = useState({}); 
  const [equityCurveData, setEquityCurveData] = useState([]);
  const [showClosedPositions, setShowClosedPositions] = useState(true);
  
  // --- Historical Prices State ---
  const [historicalPrices, setHistoricalPrices] = useState(() => {
    try {
      const saved = localStorage.getItem(`trade_journal_history_Default`);
      return saved ? JSON.parse(saved) : {};
    } catch (e) {
      return {};
    }
  });
  const [isFetchingHistory, setIsFetchingHistory] = useState(false);

  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [historyFilter, setHistoryFilter] = useState('All');
  const [portfolioFilter, setPortfolioFilter] = useState('All');
  
  const [tablePositionFilter, setTablePositionFilter] = useState('');
  const [tableStatusFilter, setTableStatusFilter] = useState('All');
  
  // --- Sort State ---
  const [sortConfig, setSortConfig] = useState({ key: 'Position', direction: 'asc' });

  const [stopPrices, setStopPrices] = useState({});
  const [tradeNotes, setTradeNotes] = useState({});
  const [accountEquity, setAccountEquity] = useState('');
  const [equityDate, setEquityDate] = useState('');

  const [advancedStats, setAdvancedStats] = useState({ maxDD: 0, maxWinStreak: 0, maxLossStreak: 0, avgWinDays: 0, avgLossDays: 0 });
  const [activeTab, setActiveTab] = useState('chart');

  const [isMissingHistoryModalOpen, setIsMissingHistoryModalOpen] = useState(false);
  const [missingHistoryTickers, setMissingHistoryTickers] = useState([]);

  const [expandedMonth, setExpandedMonth] = useState(null);
  const [expandedSortConfig, setExpandedSortConfig] = useState({ key: 'date', direction: 'desc' }); // Default sorts by newest date

  // --- Refs ---
  const chartContainerRef = useRef();
  const chartRef = useRef(null);
  const seriesRef = useRef(null);
  const markersRef = useRef(null);

  const ema9SeriesRef = useRef(null);
  const ema21SeriesRef = useRef(null);
  const sma50SeriesRef = useRef(null);
  const sma200SeriesRef = useRef(null);

  const [showEMA9, setShowEMA9] = useState(true);
  const [showEMA21, setShowEMA21] = useState(true);
  const [showSMA50, setShowSMA50] = useState(true);
  const [showSMA200, setShowSMA200] = useState(true);


  const equityChartContainerRef = useRef();
  const equityChartRef = useRef(null);
  const equitySeriesRef = useRef(null);

  // --- Modal States ---
  const [isCalcModalOpen, setIsCalcModalOpen] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [uploadFormat, setUploadFormat] = useState('IB'); 
  const [isOutlookModalOpen, setIsOutlookModalOpen] = useState(false);
  const [outlookTicker, setOutlookTicker] = useState('');
  const [outlookIsFetching, setOutlookIsFetching] = useState(false);
  const [outlookResults, setOutlookResults] = useState(null); 
  const [isEntryMethodModalOpen, setIsEntryMethodModalOpen] = useState(false);
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [isPortfolioModalOpen, setIsPortfolioModalOpen] = useState(false);
  const [isManualEntryModalOpen, setIsManualEntryModalOpen] = useState(false);
  
  const [newEntryMethod, setNewEntryMethod] = useState('');
  const [newFeedback, setNewFeedback] = useState('');
  const [newPortfolio, setNewPortfolio] = useState('');

// --- Manual Trade Entry State ---
  const [manualTradeDate, setManualTradeDate] = useState(getEasternDateString());
  const [manualTradeTicker, setManualTradeTicker] = useState('');
  const [manualTradeAction, setManualTradeAction] = useState('buy');
  const [manualTradePrice, setManualTradePrice] = useState('');
  const [manualTradeQty, setManualTradeQty] = useState('');
  const [manualTradePortfolio, setManualTradePortfolio] = useState('');
  const [manualTradeCommission, setManualTradeCommission] = useState('');
  const [isSubmittingTrade, setIsSubmittingTrade] = useState(false); 

  const [manualAssetType, setManualAssetType] = useState('stock'); 
  const [manualOptionType, setManualOptionType] = useState('call'); 
  const [manualStrike, setManualStrike] = useState('');
  const [manualExpiration, setManualExpiration] = useState('');

  const [manualOptionPrices, setManualOptionPrices] = useState({});

  // --- Calculator State ---
  const [calcMode, setCalcMode] = useState('position');
  const [calcTicker, setCalcTicker] = useState('');
  const [isFetchingPrice, setIsFetchingPrice] = useState(false);
  const [calcTotalCapital, setCalcTotalCapital] = useState('');
  const [calcPositionPct, setCalcPositionPct] = useState('');
  const [calcRiskPct, setCalcRiskPct] = useState('');
  const [calcEntryPrice, setCalcEntryPrice] = useState('');
  const [calcHighOfDay, setCalcHighOfDay] = useState(null);
  const [calcLowOfDay, setCalcLowOfDay] = useState(null);
  const [calcStopLoss, setCalcStopLoss] = useState('');

// --- DB Equity Curve State ---
  const [dbEquityCurve, setDbEquityCurve] = useState([]);
  const [isCalculatingCurve, setIsCalculatingCurve] = useState(false);

  // --- Fetch DB Equity Curve ---
  const fetchEquityCurveFromDB = async () => {
    if (!selectedPortfolio) return;
    try {
      const { data, error } = await supabase
        .from('portfolio_equity_history')
        .select('*')
        .eq('portfolio', selectedPortfolio)
        .order('record_date', { ascending: true });

      if (error) throw error;

      if (data) {
        const formattedCurve = data.map(row => ({
          time: row.record_date,
          value: Number(row.total_equity),
          cash: Number(row.cash_balance),
          openValue: Number(row.open_market_value)
        }));
        setDbEquityCurve(formattedCurve);
      }
    } catch (error) { 
      console.error("Error fetching DB equity curve:", error.message); 
    }
  };

  // Handle Equity persistence per portfolio
  useEffect(() => {
    if (selectedPortfolio) {
      const savedEquity = localStorage.getItem(`trade_journal_equity_${selectedPortfolio}`);
      const savedDate = localStorage.getItem(`trade_journal_equity_date_${selectedPortfolio}`);
      setAccountEquity(savedEquity || '');
      setEquityDate(savedDate || '');
      
      // Load specific cached history when portfolio changes
      try {
        const savedHistory = localStorage.getItem(`trade_journal_history_${selectedPortfolio}`);
        setHistoricalPrices(savedHistory ? JSON.parse(savedHistory) : {});
      } catch (e) {
        setHistoricalPrices({});
      }
    }
  }, [selectedPortfolio]);

  useEffect(() => {
    if (selectedPortfolio && accountEquity !== undefined) {
      localStorage.setItem(`trade_journal_equity_${selectedPortfolio}`, accountEquity);
    }
    if (selectedPortfolio && equityDate !== undefined) {
      localStorage.setItem(`trade_journal_equity_date_${selectedPortfolio}`, equityDate);
    }
  }, [accountEquity, equityDate, selectedPortfolio]);

  const handleLogin = (e) => {
    e.preventDefault();
    if (passwordInput === import.meta.env.VITE_APP_PASSWORD) {
      setIsAuthenticated(true); setAuthError(false);
    } else {
      setAuthError(true); setPasswordInput('');
    }
  };

  const isOptionTicker = (ticker) => {
    return /[0-9]+(\.[0-9]+)?[CP]\s*\(?/i.test(ticker);
  };

  const requestSort = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const requestExpandedSort = (key) => {
    let direction = 'asc';
    if (expandedSortConfig.key === key && expandedSortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setExpandedSortConfig({ key, direction });
  };

  // --- DB FETCHING FUNCTIONS ---
  const fetchSettingsFromDB = async () => {
    try {
      const { data, error } = await supabase.from('user_settings').select('*');
      if (error) throw error;
      if (data) {
        const ports = data.find(r => r.setting_type === 'portfolios');
        const entries = data.find(r => r.setting_type === 'entry_methods');
        const fbs = data.find(r => r.setting_type === 'feedbacks');
        
        if (ports && ports.setting_values?.length > 0) {
          setPortfolios(ports.setting_values);
          if (!ports.setting_values.includes(selectedPortfolio)) {
            setSelectedPortfolio(ports.setting_values[0]);
          }
        }
        if (entries) setEntryMethods(entries.setting_values || []);
        if (fbs) setFeedbacks(fbs.setting_values || []);
      }
    } catch (error) { console.error("Error fetching settings:", error.message); }
  };

  const updateSettingInDB = async (settingType, newValuesArray) => {
    try {
      const { error } = await supabase.from('user_settings').upsert(
        { setting_type: settingType, setting_values: newValuesArray }, 
        { onConflict: 'setting_type' }
      );
      if (error) {
        console.error(`Supabase error saving ${settingType}:`, error);
        alert(`Database Save Failed: ${error.message}`);
      }
    } catch (error) { console.error(`Network error saving ${settingType}:`, error.message); }
  };

  const fetchStopsFromDB = async () => {
    try {
      const { data, error } = await supabase.from('active_stops').select('*').eq('portfolio', selectedPortfolio);
      if (error) throw error;
      if (data) {
        const stopsObj = {};
        data.forEach(row => { 
          stopsObj[row.position_id] = { current: row.stop_price, initial: row.initial_stop }; 
        });
        setStopPrices(stopsObj);
      }
    } catch (error) { console.error("Error fetching stops from DB:", error.message); }
  };

  const fetchNotesFromDB = async () => {
    try {
      const { data, error } = await supabase.from('trade_notes').select('*').eq('portfolio', selectedPortfolio);
      if (error) throw error;
      if (data) {
        const notesObj = {};
        data.forEach(row => { 
          notesObj[row.position_id] = { note: row.note || '', entryMethod: row.entry_method || '', feedback: row.feedback || '' }; 
        });
        setTradeNotes(notesObj);
      }
    } catch (error) { console.error("Error fetching notes from DB:", error.message); }
  };

  const fetchTradesFromDB = async () => {
    if (!selectedPortfolio) return;
    try {
      let query = supabase.from('trades').select('*').eq('portfolio', selectedPortfolio);
      if (startDate) query = query.gte('trade_date', startDate);
      if (endDate) query = query.lte('trade_date', endDate);
      const { data, error } = await query;
      if (error) throw error;

      const formattedTrades = data.map(row => ({
        id: row.id, 
        formattedDate: row.trade_date, 
        ticker: row.ticker, 
        'buy/sell': row.action, 
        price: Number(row.price), 
        quantity: Number(row.quantity),
        commission: Number(row.commission || 0)
      })).sort((a, b) => {
        const dateA = new Date(a.formattedDate); const dateB = new Date(b.formattedDate);
        if (dateA.getTime() === dateB.getTime()) {
          if (a['buy/sell'] === 'buy' && b['buy/sell'] === 'sell') return -1;
          if (a['buy/sell'] === 'sell' && b['buy/sell'] === 'buy') return 1;
          return 0;
        }
        return dateA - dateB;
      });
      setTrades(formattedTrades);
    } catch (error) { console.error("Error fetching from DB:", error.message); }
  };

  useEffect(() => {
    if (isAuthenticated) {
      fetchSettingsFromDB();
    }
  }, [isAuthenticated]);

  useEffect(() => { 
    if (isAuthenticated) { 
      setTrades([]); 
      setTickerStats({}); 
      setStopPrices({}); 
      setTradeNotes({}); 
      setSelectedTicker(null);
      setPortfolioFilter('All');
      setHistoryFilter('All');

      fetchTradesFromDB(); 
      fetchStopsFromDB(); 
      fetchNotesFromDB(); 
      fetchEquityCurveFromDB();
    } 
  }, [startDate, endDate, isAuthenticated, selectedPortfolio]);

  const handleStopChange = (posId, field, value) => {
    setStopPrices(prev => ({
      ...prev,
      [posId]: { ...(prev[posId] || {}), [field]: value }
    }));
  };

  const syncStopData = async (posId) => {
    const data = stopPrices[posId] || {};
    const currentVal = parseFloat(data.current);
    const initialVal = parseFloat(data.initial);
    const isEmpty = isNaN(currentVal) && isNaN(initialVal);
    
    try {
      if (isEmpty) {
        await supabase.from('active_stops').delete().match({ portfolio: selectedPortfolio, position_id: posId });
      } else {
        await supabase.from('active_stops').upsert({ 
          portfolio: selectedPortfolio, 
          position_id: posId, 
          stop_price: isNaN(currentVal) ? null : currentVal,
          initial_stop: isNaN(initialVal) ? null : initialVal
        });
      }
    } catch (error) { console.error("Error syncing stops:", error.message); }
  };

  const handleNoteDataChange = (posId, field, value) => {
    setTradeNotes(prev => ({
      ...prev,
      [posId]: { ...(prev[posId] || { note: '', entryMethod: '', feedback: '' }), [field]: value }
    }));
  };

  const syncTradeNoteData = async (posId) => {
    const currentData = tradeNotes[posId] || { note: '', entryMethod: '', feedback: '' };
    const isEmpty = (!currentData.note || currentData.note.trim() === '') && (!currentData.entryMethod || currentData.entryMethod.trim() === '') && (!currentData.feedback || currentData.feedback.trim() === '');
    
    try {
      if (isEmpty) {
        await supabase.from('trade_notes').delete().match({ portfolio: selectedPortfolio, position_id: posId });
      } else {
        await supabase.from('trade_notes').upsert({ 
          portfolio: selectedPortfolio,
          position_id: posId, 
          note: currentData.note,
          entry_method: currentData.entryMethod,
          feedback: currentData.feedback
        });
      }
    } catch (error) { console.error("Error syncing trade note:", error.message); }
  };

  const handleAddPortfolio = async () => {
    const trimmed = newPortfolio.trim();
    if (trimmed && !portfolios.includes(trimmed)) {
      const updated = [...portfolios, trimmed];
      setPortfolios(updated);
      await updateSettingInDB('portfolios', updated);
      setNewPortfolio('');
      setSelectedPortfolio(trimmed);
    }
  };

  const handleRemovePortfolio = async (item) => {
    if (portfolios.length === 1) { alert("You must have at least one portfolio."); return; }
    const updated = portfolios.filter(p => p !== item);
    setPortfolios(updated);
    await updateSettingInDB('portfolios', updated);
    if (selectedPortfolio === item) setSelectedPortfolio(updated[0]);
  };

  const handleAddEntryMethod = () => {
    const trimmed = newEntryMethod.trim();
    if (trimmed && !entryMethods.includes(trimmed)) {
      const updated = [...entryMethods, trimmed];
      setEntryMethods(updated);
      updateSettingInDB('entry_methods', updated);
      setNewEntryMethod('');
    }
  };

  const handleRemoveEntryMethod = (methodToRemove) => {
    const updated = entryMethods.filter(m => m !== methodToRemove);
    setEntryMethods(updated);
    updateSettingInDB('entry_methods', updated);
  };

  const handleAddFeedback = () => {
    const trimmed = newFeedback.trim();
    if (trimmed && !feedbacks.includes(trimmed)) {
      const updated = [...feedbacks, trimmed];
      setFeedbacks(updated);
      updateSettingInDB('feedbacks', updated);
      setNewFeedback('');
    }
  };

  const handleRemoveFeedback = (feedbackToRemove) => {
    const updated = feedbacks.filter(f => f !== feedbackToRemove);
    setFeedbacks(updated);
    updateSettingInDB('feedbacks', updated);
  };

  const handleManualTradeSubmit = async (e) => {
    e.preventDefault();
    if (isSubmittingTrade) return;

    if (!manualTradeDate || !manualTradeTicker || !manualTradePrice || !manualTradeQty) {
      alert("Please fill in all fields to record the trade.");
      return;
    }

    if (manualAssetType === 'option' && (!manualStrike || !manualExpiration)) {
      alert("Please provide the Strike Price and Expiration Date for the option contract.");
      return;
    }

    setIsSubmittingTrade(true);

    const parsedPrice = parseFloat(manualTradePrice);
    const parsedQty = Math.abs(parseInt(manualTradeQty, 10));
    const parsedCommission = parseFloat(manualTradeCommission) || 0;
    
    const multiplier = manualAssetType === 'option' ? 100 : 1;

    let finalTicker = manualTradeTicker.toUpperCase().trim();
    if (manualAssetType === 'option') {
      finalTicker = `${finalTicker} ${manualStrike}${manualOptionType.toUpperCase()[0]} (${manualExpiration})`;
    }

    const targetPortfolio = manualTradePortfolio || selectedPortfolio;
    const newTrade = {
      portfolio: targetPortfolio,
      trade_date: manualTradeDate,
      ticker: finalTicker,
      action: manualTradeAction,
      price: parsedPrice,
      quantity: parsedQty * multiplier, 
      commission: parsedCommission 
    };

    try {
      const { error } = await supabase.from('trades').insert([newTrade]);
      if (error) throw error;
      
      setIsManualEntryModalOpen(false);
      setManualTradeTicker('');
      setManualTradePrice('');
      setManualTradeQty('');
      setManualTradeCommission(''); 
      setManualStrike('');
      setManualExpiration('');
      setManualAssetType('stock');
      setManualTradeDate(getEasternDateString()); 
      setManualTradeAction('buy');
      
      if (targetPortfolio === selectedPortfolio) {
        fetchTradesFromDB();
      } else {
        alert(`Trade successfully added to ${targetPortfolio}.`);
      }
    } catch (error) { 
      console.error("Error adding trade:", error.message); 
      alert("Failed to add trade. Please try again."); 
    } finally {
      setIsSubmittingTrade(false);
    }
  };

  const handleManualPriceChange = (statId, value) => {
    setManualOptionPrices(prev => ({
      ...prev,
      [statId]: value
    }));

    setTickerStats(prevStats => {
      const updated = { ...prevStats };
      if (updated[statId]) {
        const numVal = parseFloat(value);
        const effectivePrice = isNaN(numVal) ? 0 : numVal;
        updated[statId].currentPrice = effectivePrice;
        
        const s = updated[statId];
        if (s.qty !== 0) {
          if (s.positionType === 'SHORT' || s.qty < 0) {
            s.openPL = (s.avgCost - effectivePrice) * Math.abs(s.qty);
          } else {
            s.openPL = (effectivePrice - s.avgCost) * s.qty;
          }
        }
      }
      return updated;
    });
  };

  const handleDeleteTrade = async (tradeId, e) => {
    e.stopPropagation(); 
    if (!window.confirm("Are you sure you want to delete this trade?")) return;

    try {
      const { error } = await supabase.from('trades').delete().eq('id', tradeId);
      if (error) throw error;
      fetchTradesFromDB();
    } catch (error) {
      console.error("Error deleting trade:", error.message);
      alert("Failed to delete trade. Please try again.");
    }
  };

  const handleFileUpload = (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const isStandard = uploadFormat === 'Standard';

    Papa.parse(file, {
      header: isStandard, skipEmptyLines: true,
      transformHeader: function(h) { return isStandard ? h.trim().replace(/^\uFEFF/, '') : h; },
      complete: async (results) => {
        try {
          let dbTrades = [];

          if (uploadFormat === 'IB') {
            const rows = results.data;
            const filteredRows = rows.filter(row => row[0] === 'Transaction History' && row[1] === 'Data' && (row[5] === 'Buy' || row[5] === 'Sell') && row[6] && row[6].trim().length < 6);
            dbTrades = filteredRows.map(row => {
              const rawDate = row[2].replace(/-/g, '');
              const formattedDate = `${rawDate.substring(0, 4)}-${rawDate.substring(4, 6)}-${rawDate.substring(6, 8)}`;
              let ticker = row[6].trim();
              if ((row[9] ? row[9].trim() : '') === 'CAD' && !ticker.includes('.')) ticker = `${ticker}.TO`;
              return { portfolio: selectedPortfolio, trade_date: formattedDate, ticker: ticker, action: row[5].toLowerCase().trim(), price: parseFloat(row[8]), quantity: Math.abs(parseInt(row[7], 10)) };
            });
          } else if (uploadFormat === 'Questrade') {
            alert("Questrade parsing logic coming soon!");
            setIsUploadModalOpen(false); event.target.value = null; return;
          } else {
            dbTrades = results.data.filter(trade => trade.date && trade.ticker).map((trade) => {
                const dateStr = String(trade.date).trim();
                return { portfolio: selectedPortfolio, trade_date: `${dateStr.substring(0, 4)}-${dateStr.substring(4, 6)}-${dateStr.substring(6, 8)}`, ticker: trade.ticker.trim(), action: trade['buy/sell'] ? trade['buy/sell'].toLowerCase().trim() : '', price: parseFloat(trade.price), quantity: Math.abs(parseInt(trade.quantity, 10)) };
            });
          }

          if (dbTrades.length === 0) { alert(`No valid trades found.`); event.target.value = null; return; }
          const uniqueDates = [...new Set(dbTrades.map(trade => trade.trade_date))];
          
          if (!window.confirm(`Proceed with uploading trades to [${selectedPortfolio}]?`)) { event.target.value = null; return; }

          await supabase.from('trades').delete().in('trade_date', uniqueDates).eq('portfolio', selectedPortfolio);
          const { error } = await supabase.from('trades').insert(dbTrades);
          if (error) throw error;
          
          alert(`Trades successfully synced to ${selectedPortfolio}!`); 
          fetchTradesFromDB(); 
          setIsUploadModalOpen(false);
        } catch (error) { console.error("Upload error:", error); alert("Failed to process the file."); }
        event.target.value = null; 
      }
    });
  };

  const handleExportCSV = () => {
    if (Object.keys(tickerStats).length === 0) { alert("No data available to export."); return; }
    const exportData = Object.values(tickerStats).sort((a, b) => a.ticker.localeCompare(b.ticker) || a.positionNum - b.positionNum).map(stat => {
        const isClosed = stat.qty === 0;
        const isShort = stat.positionType === 'SHORT';
        const breakEvenPrice = !isClosed 
          ? (isShort ? (stat.avgCost + (stat.realizedPL / Math.abs(stat.qty))) : (stat.avgCost - (stat.realizedPL / stat.qty))) 
          : null;
        const breakEvenPct = !isClosed && stat.currentPrice > 0 ? ((breakEvenPrice / stat.currentPrice) - 1) * 100 : null;
        const notesObj = tradeNotes[stat.id] || {};
        const stopData = stopPrices[stat.id] || {};
        const initialStop = parseFloat(stopData.initial);

        let rMultiple = null;
        let baseRiskPctStr = '';
        if (!isClosed && stat.firstDayAvgCost > 0 && stat.currentPrice > 0 && !isNaN(initialStop)) {
            const riskUnit = isShort ? (initialStop - stat.firstDayAvgCost) : (stat.firstDayAvgCost - initialStop);
            if (riskUnit > 0) {
              rMultiple = isShort ? ((stat.avgCost - stat.currentPrice) / riskUnit).toFixed(2) : ((stat.currentPrice - stat.avgCost) / riskUnit).toFixed(2);
              const baseRiskPct = (riskUnit / stat.firstDayAvgCost) * 100;
              baseRiskPctStr = `<${baseRiskPct.toFixed(2)}%>`;
            }
        }

        return {
          "Portfolio": selectedPortfolio,
          "Ticker": stat.ticker, "Cycle #": stat.positionNum, "Side": stat.positionType, "Status": isClosed ? "CLOSED" : "OPEN", "Remaining Qty": stat.qty,
          "Avg Entry Price": stat.avgCost.toFixed(2), "Net Realized P/L ($)": stat.realizedPL.toFixed(2), "Open P/L ($)": stat.qty !== 0 ? stat.openPL.toFixed(2) : "0.00",
          "Break-Even Price": breakEvenPrice !== null ? breakEvenPrice.toFixed(2) : "N/A",
          "Break-Even %": breakEvenPct !== null ? breakEvenPct.toFixed(2) + '%' : "N/A",
          "R Multiple": rMultiple !== null ? `${baseRiskPctStr} ${rMultiple}R` : "N/A",
          "Gross Profit ($)": stat.grossProfit.toFixed(2), "Gross Loss ($)": stat.grossLoss.toFixed(2), 
          "Total Trades in Cycle": stat.tradesClosed, 
          "Initial Stop": stopData.initial || "None",
          "Stop Price": stopData.current || "None", 
          "Entry Method": notesObj.entryMethod || "",
          "Feedback": notesObj.feedback || "",
          "Trade Journal Notes": notesObj.note || ""
        };
    });
    const csv = Papa.unparse(exportData);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a"); link.href = url; link.setAttribute("download", `trade_journal_${selectedPortfolio}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link); link.click(); document.body.removeChild(link);
  };

  const handleFetchOutlook = async () => {
    if (!outlookTicker) return;
    setOutlookIsFetching(true); setOutlookResults(null);
    try {
      const tkr = outlookTicker.toUpperCase().trim();
      const query = `${tkr} AND (product OR launch OR partner OR competitor OR operations)`;
      const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
      const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(rssUrl)}`;
      
      const res = await fetch(proxyUrl);
      if (!res.ok) throw new Error("Failed to fetch news");
      const xmlText = await res.text();
      const parser = new DOMParser(); const xmlDoc = parser.parseFromString(xmlText, "text/xml");
      const itemNodes = xmlDoc.querySelectorAll("item");
      
      let items = Array.from(itemNodes).map(node => ({
        title: node.querySelector("title")?.textContent || "",
        link: node.querySelector("link")?.textContent || "",
        description: node.querySelector("description")?.textContent || ""
      }));
      items = filterOperationalNews(items);
      
      const uniqueItems = []; const seenTitles = new Set();
      for (let item of items) {
          const shortTitle = item.title.substring(0, 30).toLowerCase();
          if (!seenTitles.has(shortTitle)) { seenTitles.add(shortTitle); uniqueItems.push(item); }
      }

      const finalNews = uniqueItems.slice(0, 10); 
      setOutlookResults({ news: finalNews, analysis: generateOutlookAnalysis(tkr, finalNews) });
    } catch(err) { setOutlookResults({ error: true }); }
    setOutlookIsFetching(false);
  };

  const handleDownloadHistoricalPrices = async () => {
    if (trades.length === 0) {
      alert("No trades found to fetch history for.");
      return;
    }

    setIsFetchingHistory(true);

    // Filter out options — only fetch daily history for stocks/ETFs
    const uniqueTickers = [
      ...new Set(
        trades
          .filter(t => !isOptionTicker(t.ticker))
          .map(t => t.ticker.split(' ')[0].trim())
      )
    ];

    if (uniqueTickers.length === 0) {
      alert("No stock/ETF tickers found to fetch history for (options were skipped).");
      setIsFetchingHistory(false);
      return;
    }

    const newHistory = { ...historicalPrices };
    const failedTickers = [];

    for (let cleanTicker of uniqueTickers) {
      const fetchUrl = import.meta.env.PROD
        ? `/api/yahoo/${cleanTicker}?interval=1d&range=1y`
        : `https://api.allorigins.win/raw?url=${encodeURIComponent(`https://query1.finance.yahoo.com/v8/finance/chart/${cleanTicker}?interval=1d&range=1y`)}`;

      try {
        const res = await fetch(fetchUrl);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const data = await res.json();

        if (data.chart && data.chart.result && data.chart.result.length > 0) {
          const result = data.chart.result[0];
          const timestamps = result.timestamp;
          const closes = result.indicators?.quote?.[0]?.close;

          if (!timestamps || !closes || closes.length === 0) {
            throw new Error('No price data available');
          }

          const priceMap = {};
          for (let i = 0; i < timestamps.length; i++) {
            if (closes[i] !== null && closes[i] !== undefined) {
              const dateStr = new Date(timestamps[i] * 1000).toISOString().split('T')[0];
              priceMap[dateStr] = closes[i];
            }
          }

          if (Object.keys(priceMap).length === 0) {
            throw new Error('No valid closing prices');
          }

          newHistory[cleanTicker] = priceMap;
        } else {
          failedTickers.push({ ticker: cleanTicker, reason: 'No data returned (possibly delisted)' });
        }
      } catch (err) {
        console.warn(`Skipping ${cleanTicker}: ${err.message}`);
        failedTickers.push({ ticker: cleanTicker, reason: err.message });
      }

      // Small delay to avoid proxy rate limits
      await new Promise(r => setTimeout(r, 400));
    }

    setHistoricalPrices(newHistory);
    localStorage.setItem(`trade_journal_history_${selectedPortfolio}`, JSON.stringify(newHistory));
    setIsFetchingHistory(false);

    if (failedTickers.length > 0) {
      setMissingHistoryTickers(failedTickers);
      setIsMissingHistoryModalOpen(true);
    } else {
      alert(`Successfully cached historical prices for all ${uniqueTickers.length} stock(s)!`);
    }
  };

  const handleCalculateAndStoreEquity = async () => {
    if (trades.length === 0) {
      alert("No trades available to calculate.");
      return;
    }

    setIsCalculatingCurve(true);
    const parsedBaseEquity = parseFloat(accountEquity) || 0;
    
    // Generate the curve using your cash-based logic
    const generatedCurve = calculateEquityCurve(trades, parsedBaseEquity);
    
    // Format for Supabase
    const recordsToUpsert = generatedCurve.map(data => ({
      portfolio: selectedPortfolio,
      record_date: data.time,
      cash_balance: parseFloat(data.cash.toFixed(2)),
      open_market_value: parseFloat(data.openValue.toFixed(2)),
      total_equity: parseFloat(data.value.toFixed(2))
    }));

    try {
      // FIX: Removed the space between the column names in onConflict
      const { error } = await supabase
        .from('portfolio_equity_history')
        .upsert(recordsToUpsert, { onConflict: 'portfolio,record_date' });
        
      if (error) {
        console.error("Supabase Error Details:", error);
        throw error;
      }
      
      alert(`Successfully calculated and saved ${recordsToUpsert.length} days of equity history!`);
      fetchEquityCurveFromDB();
      
    } catch (err) {
      console.error("Error storing equity history:", err);
      // FIX: Alert now shows the exact database error message for easier debugging
      alert(`Failed to save to DB: ${err.message || 'Unknown error. Check console.'}`);
    } finally {
      setIsCalculatingCurve(false);
    }
  };

  const calculateEquityCurve = (tradesList, baseEquity) => {
    if (!tradesList || tradesList.length === 0) return [];

    const parsedBaseEquity = baseEquity > 0 ? baseEquity : 0;
    
    // Sort all trades chronologically oldest to newest
    const sortedTrades = [...tradesList].sort((a, b) => new Date(a.formattedDate) - new Date(b.formattedDate));
    const startDateStr = sortedTrades[0].formattedDate;
    const todayStr = getEasternDateString();

    const [startYear, startMonth, startDay] = startDateStr.split('-').map(Number);
    const [endYear, endMonth, endDay] = todayStr.split('-').map(Number);
    
    let curr = new Date(startYear, startMonth - 1, startDay);
    const end = new Date(endYear, endMonth - 1, endDay);

    const fullCurveData = [];

    // Loop through every single calendar day from your first trade to today
    while (curr <= end) {
      const yyyy = curr.getFullYear();
      const mm = String(curr.getMonth() + 1).padStart(2, '0');
      const dd = String(curr.getDate()).padStart(2, '0');
      const dateStr = `${yyyy}-${mm}-${dd}`;

      // 1. Get all trades that happened ON or BEFORE this specific day
      const activeTradesSoFar = sortedTrades.filter(t => t.formattedDate <= dateStr);

      // 2. Calculate your exact Cash Balance up to this day
      let currentCash = parsedBaseEquity;
      const inventory = {}; 6

      activeTradesSoFar.forEach(trade => {
        const tkr = trade.ticker;
        if (!inventory[tkr]) inventory[tkr] = { qty: 0, totalCost: 0 };

        const tradeValue = trade.price * trade.quantity;
        const commission = trade.commission || 0;

        if (trade['buy/sell'] === 'buy') {
          currentCash -= tradeValue; 
          currentCash -= commission; 
          inventory[tkr].qty += trade.quantity; 
          inventory[tkr].totalCost += tradeValue; 
        } else if (trade['buy/sell'] === 'sell') {
          currentCash += tradeValue; 
          currentCash -= commission; 
          inventory[tkr].qty -= trade.quantity; 
          inventory[tkr].totalCost -= tradeValue;
        }
      });

      // 3. Calculate Market Value of Open Positions for this specific day
      let openPositionsMarketValue = 0;
      
      Object.keys(inventory).forEach(tkr => {
        const pos = inventory[tkr];
        
        if (pos.qty !== 0) {
          const cleanTkr = tkr.split(' ')[0]; // Strip options/dates to match Yahoo History
          
          let dayPrice = historicalPrices[cleanTkr]?.[dateStr];

          // NEW LOGIC: If it's a weekend/holiday, look backward up to 7 days for the last closing price
          if (dayPrice === undefined) {
            let lookback = new Date(curr);
            for (let i = 1; i <= 7; i++) {
              lookback.setDate(lookback.getDate() - 1);
              const lbYyyy = lookback.getFullYear();
              const lbMm = String(lookback.getMonth() + 1).padStart(2, '0');
              const lbDd = String(lookback.getDate()).padStart(2, '0');
              const lbDateStr = `${lbYyyy}-${lbMm}-${lbDd}`;
              
              if (historicalPrices[cleanTkr]?.[lbDateStr] !== undefined) {
                dayPrice = historicalPrices[cleanTkr][lbDateStr];
                break;
              }
            }
          }
          
          // Absolute fallback if no history exists at all (e.g., IPO day mismatch)
          if (dayPrice === undefined) {
             dayPrice = Math.abs(pos.totalCost / pos.qty); 
          }
          
          openPositionsMarketValue += (pos.qty * dayPrice);
        }
      });

      // 4. Total Equity = Cash + Open Market Value
      const totalDayEquity = currentCash + openPositionsMarketValue;

      fullCurveData.push({
        time: dateStr,
        value: totalDayEquity,
        cash: currentCash,             
        openValue: openPositionsMarketValue 
      });

      curr.setDate(curr.getDate() + 1);
    }

    return fullCurveData;
  };

  useEffect(() => {
    if (trades.length === 0) {
      setTickerStats({}); setMonthlyStats({}); setAnalyzedTrades([]); setEquityCurveData([]);
      setAdvancedStats({ maxDD: 0, maxWinStreak: 0, maxLossStreak: 0, avgWinDays: 0, avgLossDays: 0 });
      return;
    }

    // --- PASS 1: Calculate Global & First Day Average Cost per Cycle (Supports LONG & SHORT) ---
    const cycleData = {};
    const tempCounters = {};

    trades.forEach(trade => {
      if (tempCounters[trade.ticker] === undefined) tempCounters[trade.ticker] = 1;
      const posNum = tempCounters[trade.ticker];
      const posId = `${trade.ticker}-${posNum}`;

      if (!cycleData[posId]) {
        const isShortCycle = trade['buy/sell'] === 'sell';
        cycleData[posId] = { 
          positionType: isShortCycle ? 'SHORT' : 'LONG',
          totalEntryQty: 0, totalEntryCost: 0, globalAvgCost: 0, qtyTracker: 0,
          firstEntryDate: null, firstDayEntryQty: 0, firstDayEntryCost: 0, firstDayAvgCost: 0
        };
      }

      const cd = cycleData[posId];
      const isShort = cd.positionType === 'SHORT';
      const isEntryAction = isShort ? (trade['buy/sell'] === 'sell') : (trade['buy/sell'] === 'buy');
      const isExitAction = isShort ? (trade['buy/sell'] === 'buy') : (trade['buy/sell'] === 'sell');

      if (isEntryAction) {
        if (!cd.firstEntryDate) {
          cd.firstEntryDate = trade.formattedDate;
        }
        if (trade.formattedDate === cd.firstEntryDate) {
          cd.firstDayEntryQty += trade.quantity;
          cd.firstDayEntryCost += (trade.price * trade.quantity);
        }

        cd.qtyTracker += (isShort ? -trade.quantity : trade.quantity);
        cd.totalEntryQty += trade.quantity;
        cd.totalEntryCost += (trade.price * trade.quantity);
      } else if (isExitAction) {
        cd.qtyTracker += (isShort ? trade.quantity : -trade.quantity);
        if (Math.abs(cd.qtyTracker) <= 0.0001) { 
          cd.qtyTracker = 0;
          tempCounters[trade.ticker]++;
        }
      }
    });

    Object.values(cycleData).forEach(cd => {
      cd.globalAvgCost = cd.totalEntryQty > 0 ? cd.totalEntryCost / cd.totalEntryQty : 0;
      cd.firstDayAvgCost = cd.firstDayEntryQty > 0 ? cd.firstDayEntryCost / cd.firstDayEntryQty : 0;
    });

    // --- PASS 2: Main Processing Pipeline ---
    const stats = {}; 
    const mStats = {}; 
    const positionCounters = {}; 
    const enrichedTradesList = []; 
    let realizedEvents = []; 
    
    trades.forEach(trade => {
      if (positionCounters[trade.ticker] === undefined) positionCounters[trade.ticker] = 1;
      const currentPosNum = positionCounters[trade.ticker];
      const posId = `${trade.ticker}-${currentPosNum}`;

      enrichedTradesList.push({ ...trade, positionNum: currentPosNum });
      const cd = cycleData[posId] || {};
      const isShort = cd.positionType === 'SHORT';

      if (!stats[posId]) {
        stats[posId] = { 
          id: posId, ticker: trade.ticker, positionNum: currentPosNum, 
          positionType: isShort ? 'SHORT' : 'LONG',
          qty: 0, 
          realizedPL: 0, 
          avgCost: cd.globalAvgCost, 
          firstDayAvgCost: cd.firstDayAvgCost,
          currentPrice: 0, openPL: 0,
          openLots: [], totalDaysHeld: 0, sharesClosed: 0, tradesClosed: 0, 
          winningTrades: 0, losingTrades: 0, grossProfit: 0, grossLoss: 0, totalClosedCost: 0,
          winDays: 0, winShares: 0, lossDays: 0, lossShares: 0
        };
      }
      
      const s = stats[posId]; 
      const tradeDate = new Date(trade.formattedDate);
      
      const isEntryAction = isShort ? (trade['buy/sell'] === 'sell') : (trade['buy/sell'] === 'buy');
      const isExitAction = isShort ? (trade['buy/sell'] === 'buy') : (trade['buy/sell'] === 'sell');

      if (isEntryAction) {
        s.qty += (isShort ? -trade.quantity : trade.quantity); 
        s.openLots.push({ date: tradeDate, qty: trade.quantity });
      } else if (isExitAction) {
        const fixedAvgCost = s.avgCost; 
        const closedCost = fixedAvgCost * trade.quantity; 
        
        // P/L Calculation: Long vs Short
        const pl = isShort 
          ? trade.quantity * (fixedAvgCost - trade.price)
          : trade.quantity * (trade.price - fixedAvgCost);
          
        const plPct = isShort
          ? (fixedAvgCost > 0 ? (fixedAvgCost - trade.price) / fixedAvgCost : 0)
          : (fixedAvgCost > 0 ? (trade.price - fixedAvgCost) / fixedAvgCost : 0);
        
        const isAfterEquityDate = !equityDate || trade.formattedDate >= equityDate;
        if (isAfterEquityDate) {
          s.realizedPL += pl;
        }

        s.totalClosedCost += closedCost; 
        s.qty += (isShort ? trade.quantity : -trade.quantity); 
        s.tradesClosed++;
        
        if (pl > 0) s.grossProfit += pl; 
        if (pl < 0) s.grossLoss += Math.abs(pl); 
        
        if (plPct > 0.005) s.winningTrades++; 
        else if (plPct < -0.005) s.losingTrades++;

        if (isAfterEquityDate) {
          realizedEvents.push({ date: trade.formattedDate, dateObj: tradeDate, pl: pl, plPct: plPct }); 
        }

        const yyyy = tradeDate.getFullYear(); const mm = String(tradeDate.getMonth() + 1).padStart(2, '0'); const monthKey = `${yyyy}-${mm}`; 
        if (!mStats[monthKey]) mStats[monthKey] = { monthKey, realizedPL: 0, grossProfit: 0, grossLoss: 0, tradesClosed: 0, winningTrades: 0, losingTrades: 0, eomEquity: 0, closedTradesList: [] };

        if (isAfterEquityDate) {
          mStats[monthKey].realizedPL += pl; 
        }
        mStats[monthKey].tradesClosed++;
        mStats[monthKey].closedTradesList.push({
          ticker: trade.ticker,
          positionNum: currentPosNum,
          date: trade.formattedDate,
          qty: trade.quantity,
          price: trade.price,
          pl: pl,
          plPct: plPct
        });
        
        if (pl > 0) mStats[monthKey].grossProfit += pl; 
        if (pl < 0) mStats[monthKey].grossLoss += Math.abs(pl); 
        
        if (plPct > 0.005) mStats[monthKey].winningTrades++; 
        else if (plPct < -0.005) mStats[monthKey].losingTrades++;

        let qtyToClose = trade.quantity;
        while (qtyToClose > 0 && s.openLots.length > 0) {
          let lot = s.openLots[0]; let closeQty = Math.min(qtyToClose, lot.qty); let daysHeld = (tradeDate - lot.date) / (1000 * 60 * 60 * 24);
          s.totalDaysHeld += (daysHeld * closeQty); s.sharesClosed += closeQty;
          
          if (plPct > 0.005) { s.winDays += (daysHeld * closeQty); s.winShares += closeQty; } 
          else if (plPct < -0.005) { s.lossDays += (daysHeld * closeQty); s.lossShares += closeQty; }
          
          lot.qty -= closeQty; qtyToClose -= closeQty; if (lot.qty === 0) s.openLots.shift();
        }
        
        if (Math.abs(s.qty) <= 0.0001) { 
          s.qty = 0; 
          positionCounters[trade.ticker]++;
        }
      }
    });

    const parsedBaseEquity = parseFloat(accountEquity) || 0;
    let runningPL = 0;
    Object.keys(mStats).sort().forEach(key => {
        runningPL += mStats[key].realizedPL;
        mStats[key].eomEquity = parsedBaseEquity > 0 ? parsedBaseEquity + runningPL : 0;
    });

    // Mark-to-Market Equity Curve generation using historical data
    const initialEquityCurve = calculateEquityCurve(trades, parsedBaseEquity);
    setEquityCurveData(initialEquityCurve);

    setMonthlyStats(mStats); setAnalyzedTrades(enrichedTradesList);

    let peak = 0; let maxDD = 0; let cumulative = 0; let curWin = 0, maxWinStreak = 0; let curLoss = 0, maxLossStreak = 0;
    realizedEvents.forEach(e => {
      cumulative += e.pl; if (cumulative > peak) peak = cumulative;
      let drawdown = peak - cumulative; if (drawdown > maxDD) maxDD = drawdown;
      
      if (e.plPct > 0.005) { curWin++; maxWinStreak = Math.max(maxWinStreak, curWin); curLoss = 0; } 
      else if (e.plPct < -0.005) { curLoss++; maxLossStreak = Math.max(maxLossStreak, curLoss); curWin = 0; }
    });

    let totalWinDays = 0, totalWinShares = 0; let totalLossDays = 0, totalLossShares = 0;
    Object.values(stats).forEach(s => { totalWinDays += s.winDays; totalWinShares += s.winShares; totalLossDays += s.lossDays; totalLossShares += s.lossShares; });
    const avgWinDays = totalWinShares > 0 ? (totalWinDays / totalWinShares).toFixed(1) : 0;
    const avgLossDays = totalLossShares > 0 ? (totalLossDays / totalLossShares).toFixed(1) : 0;
    
    setAdvancedStats({ maxDD, maxWinStreak, maxLossStreak, avgWinDays, avgLossDays });
    setTickerStats({ ...stats }); 

    // Fetch live market prices and dynamically re-calculate open P/L for Short and Long
    const fetchCurrentPrices = async () => {
      try {
        const openPositions = Object.values(stats).filter(stat => stat.qty !== 0);
        if (openPositions.length === 0) return;

        const uniqueOpenTickers = [...new Set(openPositions.map(s => s.ticker))];
        for (let i = 0; i < uniqueOpenTickers.length; i++) {
          const ticker = uniqueOpenTickers[i];
          const fetchUrl = import.meta.env.PROD ? `/api/yahoo/${ticker}?interval=1d&range=5d` : `https://api.allorigins.win/raw?url=${encodeURIComponent(`https://query1.finance.yahoo.com/v8/finance/chart/${ticker}?interval=1d&range=5d`)}`;
          try {
            const res = await fetch(fetchUrl); const data = await res.json();
            if (data.chart && data.chart.result && data.chart.result.length > 0) {
              const quote = data.chart.result[0].indicators.quote[0]; const closes = quote.close.filter(c => c !== null && c !== undefined);
              if (closes.length > 0) {
                const latestClosePrice = closes[closes.length - 1];
                openPositions.forEach(stat => { 
                  if (stat.ticker === ticker) { 
                    stat.currentPrice = latestClosePrice; 
                    if (stat.positionType === 'SHORT' || stat.qty < 0) {
                      stat.openPL = (stat.avgCost - latestClosePrice) * Math.abs(stat.qty);
                    } else {
                      stat.openPL = (latestClosePrice - stat.avgCost) * stat.qty;
                    }
                  } 
                });
              }
            }
          } catch (error) {}
          
          setTickerStats({ ...stats }); 
          
          // Re-sync equity curve with current live open P/L values
          const updatedCurve = calculateEquityCurve(trades, parsedBaseEquity);
          setEquityCurveData(updatedCurve);

          await new Promise(r => setTimeout(r, 200));
        }
      } catch (error) {}
    };
    fetchCurrentPrices();
  }, [trades, accountEquity, equityDate, historicalPrices]);

  // Handle Chart Initialization & Resize Logic
  useEffect(() => {
    if (isAuthenticated && chartContainerRef.current && activeTab === 'chart') {
      const chart = createChart(chartContainerRef.current, {
        width: chartContainerRef.current.clientWidth, 
        height: chartContainerRef.current.clientHeight,
        layout: { background: { color: '#ffffff' }, textColor: '#333', fontSize: 10 },
        grid: { vertLines: { color: '#eee' }, horzLines: { color: '#eee' } },
      });
      const candlestickSeries = chart.addSeries(CandlestickSeries, {
        upColor: '#26a69a', downColor: '#ef5350', borderVisible: false, wickUpColor: '#26a69a', wickDownColor: '#ef5350'
      });

      const ema9Series = chart.addSeries(LineSeries, {
        color: '#8e24aa', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false
      });
      const ema21Series = chart.addSeries(LineSeries, {
        color: '#f57c00', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false
      });
      const sma50Series = chart.addSeries(LineSeries, {
        color: '#1565c0', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false
      });
      const sma200Series = chart.addSeries(LineSeries, {
        color: '#d32f2f', lineWidth: 2, priceLineVisible: false, lastValueVisible: false
      });

      chartRef.current = chart;
      seriesRef.current = candlestickSeries;
      ema9SeriesRef.current = ema9Series;
      ema21SeriesRef.current = ema21Series;
      sma50SeriesRef.current = sma50Series;
      sma200SeriesRef.current = sma200Series;

      chartRef.current = chart; seriesRef.current = candlestickSeries;

      const resizeObserver = new ResizeObserver(entries => {
        if (entries.length === 0 || entries[0].target !== chartContainerRef.current) return;
        const newRect = entries[0].contentRect;
        chart.applyOptions({ width: newRect.width, height: newRect.height });
      });
      resizeObserver.observe(chartContainerRef.current);

      return () => {
        resizeObserver.disconnect();
        chart.remove();
        markersRef.current = null;
        ema9SeriesRef.current = null;
        ema21SeriesRef.current = null;
        sma50SeriesRef.current = null;
        sma200SeriesRef.current = null;
      };

    }
  }, [isAuthenticated, activeTab]);

  // Handle Equity Curve Chart Init & Live Data Updates
  useEffect(() => {
    if (isAuthenticated && equityChartContainerRef.current && activeTab === 'equityCurve' && dbEquityCurve.length > 0) { // <-- Change here
      if (!equityChartRef.current) {
        const chart = createChart(equityChartContainerRef.current, {
          width: equityChartContainerRef.current.clientWidth,
          height: equityChartContainerRef.current.clientHeight,
          layout: { background: { color: '#ffffff' }, textColor: '#333', fontSize: 10 },
          grid: { vertLines: { color: '#eee' }, horzLines: { color: '#eee' } },
        });
        const lineSeries = chart.addSeries(LineSeries, { color: '#1565c0', lineWidth: 2 });
        lineSeries.setData(dbEquityCurve); // <-- Change here
        chart.timeScale().fitContent();
        equityChartRef.current = chart; equitySeriesRef.current = lineSeries;
        
        // ... resize observer remains the same
      } else if (equitySeriesRef.current) {
        equitySeriesRef.current.setData(dbEquityCurve); // <-- Change here
        equityChartRef.current.timeScale().fitContent();
      }
    }
  }, [isAuthenticated, activeTab, dbEquityCurve]); // <-- Change dependency

  useEffect(() => {
    if (!selectedTicker || activeTab !== 'chart') return;
    
    const fetchMarketData = async () => {
      if (!seriesRef.current) return;
      const tickerTrades = analyzedTrades.filter((t) => t.ticker === selectedTicker);
      if (tickerTrades.length === 0) return;
      try {
        const fetchUrl = import.meta.env.PROD ? `/api/yahoo/${selectedTicker}?interval=1d&range=2y` : `https://api.allorigins.win/raw?url=${encodeURIComponent(`https://query1.finance.yahoo.com/v8/finance/chart/${selectedTicker}?interval=1d&range=1y`)}`;
        const response = await fetch(fetchUrl); const data = await response.json();
        if (data.chart && data.chart.result && data.chart.result.length > 0) {
          const result = data.chart.result[0]; const timestamps = result.timestamp; const quote = result.indicators.quote[0];
          const opens = quote.open, highs = quote.high, lows = quote.low, closes = quote.close;
          const realHistoricalData = []; const seenDates = new Set();
          
          for (let i = 0; i < timestamps.length; i++) {
            if (closes[i] !== null && closes[i] !== undefined) {
              const date = new Date(timestamps[i] * 1000); const formattedDate = date.toISOString().split('T')[0];
              if (!seenDates.has(formattedDate)) { 
                seenDates.add(formattedDate); 
                realHistoricalData.push({ time: formattedDate, open: opens[i], high: highs[i], low: lows[i], close: closes[i] }); 
              }
            }
          }
          realHistoricalData.sort((a, b) => new Date(a.time) - new Date(b.time)); 
          seriesRef.current.setData(realHistoricalData);
          if (ema9SeriesRef.current) {
            ema9SeriesRef.current.setData(showEMA9 ? calculateEMA(realHistoricalData, 9) : []);
          }
          if (ema21SeriesRef.current) {
            ema21SeriesRef.current.setData(showEMA21 ? calculateEMA(realHistoricalData, 21) : []);
          }
          if (sma50SeriesRef.current) {
            sma50SeriesRef.current.setData(showSMA50 ? calculateSMA(realHistoricalData, 50) : []);
          }
          if (sma200SeriesRef.current) {
            sma200SeriesRef.current.setData(showSMA200 ? calculateSMA(realHistoricalData, 200) : []);
          }

        }
        
        const markers = tickerTrades.map((trade) => {
          const colorIdx = (trade.positionNum - 1) % CYCLE_COLORS.length; const markerColor = CYCLE_COLORS[colorIdx].border;
          return { time: trade.formattedDate, position: trade['buy/sell'] === 'buy' ? 'belowBar' : 'aboveBar', color: markerColor, shape: trade['buy/sell'] === 'buy' ? 'arrowUp' : 'arrowDown', text: `${trade['buy/sell'] === 'buy' ? 'B' : 'S'} #${trade.positionNum}: ${trade.quantity} @ $${trade.price.toFixed(2)}` };
        });
        markers.sort((a, b) => new Date(a.time) - new Date(b.time));
        if (!markersRef.current) markersRef.current = createSeriesMarkers(seriesRef.current, markers); else markersRef.current.setMarkers(markers);
      } catch (error) {}
    };

    fetchMarketData();
  }, [selectedTicker, analyzedTrades, activeTab, showEMA9, showEMA21, showSMA50, showSMA200]);


  const handleCalcTickerBlur = async () => {
    if (!calcTicker) return; setIsFetchingPrice(true); setCalcHighOfDay(null); setCalcLowOfDay(null);
    try {
      const ticker = calcTicker.toUpperCase();
      const fetchUrl = import.meta.env.PROD ? `/api/yahoo/${ticker}?interval=1d&range=5d` : `https://api.allorigins.win/raw?url=${encodeURIComponent(`https://query1.finance.yahoo.com/v8/finance/chart/${ticker}?interval=1d&range=5d`)}`;
      const res = await fetch(fetchUrl); const data = await res.json();
      if (data.chart && data.chart.result && data.chart.result.length > 0) {
        const quote = data.chart.result[0].indicators.quote[0];
        const closes = quote.close.filter(c => c !== null && c !== undefined); const highs = quote.high.filter(h => h !== null && h !== undefined); const lows = quote.low.filter(l => l !== null && l !== undefined);
        if (closes.length > 0) setCalcEntryPrice(closes[closes.length - 1].toFixed(2));
        if (highs.length > 0) setCalcHighOfDay(highs[highs.length - 1].toFixed(2));
        if (lows.length > 0) setCalcLowOfDay(lows[lows.length - 1].toFixed(2));
      }
    } catch (error) {} setIsFetchingPrice(false);
  };

  const parsedEquity = parseFloat(accountEquity) || 0;

  const statsArray = Object.values(tickerStats);
  const winningPositionsForProfit = statsArray.filter(stat => stat.realizedPL > 0);
  const losingPositionsForProfit = statsArray.filter(stat => stat.realizedPL < 0);
  
  const totalRealizedPL = statsArray.reduce((sum, stat) => sum + stat.realizedPL, 0);
  const grossProfit = winningPositionsForProfit.reduce((sum, stat) => sum + stat.realizedPL, 0);
  const grossLoss = Math.abs(losingPositionsForProfit.reduce((sum, stat) => sum + stat.realizedPL, 0));
  const profitFactor = grossLoss === 0 ? (grossProfit > 0 ? 'MAX' : '0.00') : (grossProfit / grossLoss).toFixed(2);
  
  const closedCycles = statsArray.filter(stat => stat.totalClosedCost > 0);
  const hardWins = closedCycles.filter(stat => (stat.realizedPL / stat.totalClosedCost) > 0.005);
  const hardLosses = closedCycles.filter(stat => (stat.realizedPL / stat.totalClosedCost) < -0.005);
  
  const winRate = closedCycles.length === 0 ? '0.0' : ((hardWins.length / closedCycles.length) * 100).toFixed(1);
  const lossRate = closedCycles.length === 0 ? '0.0' : ((hardLosses.length / closedCycles.length) * 100).toFixed(1);

  const cyclePLPcts = closedCycles.map(stat => (stat.realizedPL / stat.totalClosedCost) * 100);
  const winPcts = cyclePLPcts.filter(pct => pct > 0.5);
  const lossPcts = cyclePLPcts.filter(pct => pct < -0.5);

  const avgWinPLPct = winPcts.length > 0 ? (winPcts.reduce((a, b) => a + b, 0) / winPcts.length) : 0;
  const avgLossPLPct = lossPcts.length > 0 ? (lossPcts.reduce((a, b) => a + b, 0) / lossPcts.length) : 0;

  const globalTotalDaysHeld = statsArray.reduce((sum, stat) => sum + stat.totalDaysHeld, 0);
  const globalSharesClosed = statsArray.reduce((sum, stat) => sum + stat.sharesClosed, 0);
  const globalAvgDaysHeld = globalSharesClosed > 0 ? (globalTotalDaysHeld / globalSharesClosed).toFixed(1) : 0;

  const totalOpenPL = statsArray.reduce((sum, stat) => sum + (stat.qty !== 0 && stat.openPL ? stat.openPL : 0), 0);
  const currentPortfolioValue = parsedEquity > 0 ? (parsedEquity + totalRealizedPL + totalOpenPL) : 0;

  const totalInvested = statsArray.reduce((sum, stat) => sum + (Math.abs(stat.qty) * (stat.currentPrice || stat.avgCost)), 0);
  const totalPosPct = currentPortfolioValue > 0 ? ((totalInvested / currentPortfolioValue) * 100).toFixed(2) : '--';

  const totalOpenHeat = statsArray.reduce((sum, stat) => {
    if (stat.qty !== 0) {
      const stopPrice = parseFloat(stopPrices[stat.id]?.current);
      if (!isNaN(stopPrice) && stat.currentPrice > 0) {
        const heat = stat.positionType === 'SHORT'
          ? (stopPrice - stat.currentPrice) * Math.abs(stat.qty)
          : (stat.currentPrice - stopPrice) * stat.qty;
        return sum + heat;
      }
    }
    return sum;
  }, 0);

  const totalOpenRisk = statsArray.reduce((sum, stat) => {
    if (stat.qty !== 0) {
      const stopPrice = parseFloat(stopPrices[stat.id]?.current);
      if (!isNaN(stopPrice) && stat.avgCost > 0) {
        const risk = stat.positionType === 'SHORT'
          ? (stopPrice - stat.avgCost) * Math.abs(stat.qty)
          : (stat.avgCost - stopPrice) * stat.qty;
        return sum + risk;
      }
    }
    return sum;
  }, 0);

  const globalRiskPct = currentPortfolioValue > 0 && totalOpenRisk > 0 ? ((totalOpenRisk / currentPortfolioValue) * 100).toFixed(2) : '--';
  const totalOpenHeatPct = currentPortfolioValue > 0 && totalOpenHeat !== 0 ? ((totalOpenHeat / currentPortfolioValue) * 100).toFixed(2) : '0.00';

  const uniqueTickers = [...new Set(trades.map(t => t.ticker))].sort();

  const parsedTotalCapital = parseFloat(calcTotalCapital) || 0;
  const parsedPositionPct = parseFloat(calcPositionPct) || 0;
  const parsedRiskPct = parseFloat(calcRiskPct) || 0;
  const parsedEntryPrice = parseFloat(calcEntryPrice) || 0;
  const parsedStopLoss = parseFloat(calcStopLoss) || 0;

  let calcShares = 0; let calcCapitalAllocated = 0; let calcOpenRiskDollar = 0; let calcOpenRiskPct = 0; let calcPositionAllocPct = 0;

  if (calcMode === 'position') {
    calcCapitalAllocated = parsedTotalCapital * (parsedPositionPct / 100);
    calcShares = parsedEntryPrice > 0 ? Math.floor(calcCapitalAllocated / parsedEntryPrice) : 0;
    if (parsedEntryPrice > 0 && parsedStopLoss > 0) {
      const riskPerShare = Math.abs(parsedEntryPrice - parsedStopLoss);
      calcOpenRiskDollar = calcShares * riskPerShare;
      if (parsedTotalCapital > 0) calcOpenRiskPct = (calcOpenRiskDollar / parsedTotalCapital) * 100;
    }
    calcPositionAllocPct = parsedPositionPct;
  } else {
    if (parsedEntryPrice > 0 && parsedStopLoss > 0 && parsedTotalCapital > 0) {
      calcOpenRiskDollar = parsedTotalCapital * (parsedRiskPct / 100);
      const riskPerShare = Math.abs(parsedEntryPrice - parsedStopLoss);
      if (riskPerShare > 0) {
        calcShares = Math.floor(calcOpenRiskDollar / riskPerShare);
        calcCapitalAllocated = calcShares * parsedEntryPrice;
        calcPositionAllocPct = (calcCapitalAllocated / parsedTotalCapital) * 100;
        calcOpenRiskPct = parsedRiskPct;
      }
    }
  }

  // ============================================================================
  // --- TABLE DATA PREPARATION & SORTING ENGINE ---
  // ============================================================================
  const tableData = Object.values(tickerStats)
    .filter(stat => {
      if (portfolioFilter !== 'All' && stat.ticker !== portfolioFilter) return false;
      const isClosed = stat.qty === 0;
      if (tableStatusFilter === 'OPEN' && isClosed) return false;
      if (tableStatusFilter === 'CLOSED' && !isClosed) return false;
      if (tableStatusFilter === 'All' && !showClosedPositions && isClosed) return false;
      if (tablePositionFilter && !stat.ticker.toLowerCase().includes(tablePositionFilter.toLowerCase())) return false;
      return true;
    })
    .map(stat => {
      const totalTickerPositions = Object.values(tickerStats).filter(s => s.ticker === stat.ticker).length;
      const displayName = totalTickerPositions > 1 ? `${stat.ticker} (#${stat.positionNum})` : stat.ticker;
      const isClosed = stat.qty === 0;
      const isShort = stat.positionType === 'SHORT';
      
      const posWinRate = stat.tradesClosed > 0 ? (stat.winningTrades / stat.tradesClosed) * 100 : 0;
      const posLossRate = stat.tradesClosed > 0 ? (stat.losingTrades / stat.tradesClosed) * 100 : 0;
      const posPF = stat.grossLoss === 0 ? (stat.grossProfit > 0 ? 999999 : 0) : (stat.grossProfit / stat.grossLoss);
      
      let daysHeldNum = 0;
      if (isClosed && stat.sharesClosed > 0) { daysHeldNum = stat.totalDaysHeld / stat.sharesClosed; } 
      else if (!isClosed && stat.qty !== 0) {
        const today = new Date(); let totalOpenDays = 0;
        stat.openLots.forEach(lot => { const days = (today - lot.date) / (1000 * 60 * 60 * 24); totalOpenDays += Math.max(0, days) * lot.qty; });
        daysHeldNum = totalOpenDays / Math.abs(stat.qty);
      }

      const stopData = stopPrices[stat.id] || {};
      const stopPrice = parseFloat(stopData.current);
      const initialStop = parseFloat(stopData.initial);

      const openRisk = !isClosed && !isNaN(stopPrice)
        ? (isShort ? (stopPrice - stat.avgCost) * Math.abs(stat.qty) : (stat.avgCost - stopPrice) * stat.qty)
        : null;

      const openHeat = !isClosed && !isNaN(stopPrice) && stat.currentPrice > 0
        ? (isShort ? (stopPrice - stat.currentPrice) * Math.abs(stat.qty) : (stat.currentPrice - stopPrice) * stat.qty)
        : null;
      
      const currentPosValue = Math.abs(stat.qty) * (stat.currentPrice || stat.avgCost);
      const tablePosSizePctNum = !isClosed && currentPortfolioValue > 0 ? (currentPosValue / currentPortfolioValue) * 100 : 0;
      
      const breakEvenPrice = !isClosed 
        ? (isShort ? (stat.avgCost + (stat.realizedPL / Math.abs(stat.qty))) : (stat.avgCost - (stat.realizedPL / stat.qty)))
        : null;

      const breakEvenPct = !isClosed && stat.currentPrice > 0 ? ((breakEvenPrice / stat.currentPrice) - 1) * 100 : null;
      
      const manualOverride = parseFloat(manualOptionPrices[stat.id]);
      const effectiveCurrentPrice = !isNaN(manualOverride) ? manualOverride : (stat.currentPrice || 0);

      const openPL = !isClosed && stat.qty > 0 && effectiveCurrentPrice > 0 ? (effectiveCurrentPrice - stat.avgCost) * stat.qty : 0;
      const openPLPct = !isClosed && stat.qty > 0 && stat.avgCost > 0 && effectiveCurrentPrice > 0 ? ((effectiveCurrentPrice - stat.avgCost) / stat.avgCost) * 100 : 0;

      let rMultipleNum = null;
      if (!isClosed && stat.firstDayAvgCost > 0 && stat.currentPrice > 0 && !isNaN(initialStop)) {
          const riskUnit = isShort ? (initialStop - stat.firstDayAvgCost) : (stat.firstDayAvgCost - initialStop);
          if (riskUnit > 0) {
            rMultipleNum = isShort ? (stat.avgCost - stat.currentPrice) / riskUnit : (stat.currentPrice - stat.avgCost) / riskUnit;
          }
      }

      return {
        statObj: stat,
        displayName,
        isClosed,
        isShort,
        posWinRate,
        posLossRate,
        posPF,
        daysHeldNum,
        stopData,
        stopPrice,
        initialStop,
        openRisk,
        openHeat,
        tablePosSizePctNum,
        breakEvenPrice,
        breakEvenPct,
        openPLPct,
        rMultipleNum,
        sortValues: {
          Position: displayName,
          Status: isClosed ? 2 : (isShort ? 1 : 0), 
          Qty: stat.qty,
          AvgEntry: stat.avgCost,
          CurrentPrice: isClosed ? -Infinity : (stat.currentPrice || 0),
          PosPct: tablePosSizePctNum,
          RealizedPL: stat.realizedPL,
          OpenPL: isClosed ? -Infinity : stat.openPL,
          OpenPLPct: isClosed ? -Infinity : openPLPct,
          BreakEven: breakEvenPrice !== null ? breakEvenPrice : -Infinity,
          RMultiple: rMultipleNum !== null ? rMultipleNum : -Infinity,
          WinLossPF: posPF,
          DaysHeld: daysHeldNum,
          InitialStop: isNaN(initialStop) ? -Infinity : initialStop,
          StopPrice: isNaN(stopPrice) ? -Infinity : stopPrice,
          OpenRisk: openRisk !== null ? openRisk : -Infinity,
          OpenHeat: openHeat !== null ? openHeat : -Infinity,
        }
      };
    });

  tableData.sort((a, b) => {
    const valA = a.sortValues[sortConfig.key];
    const valB = b.sortValues[sortConfig.key];
    
    if (valA === -Infinity && valB !== -Infinity) return 1;
    if (valB === -Infinity && valA !== -Infinity) return -1;
    
    if (valA < valB) return sortConfig.direction === 'asc' ? -1 : 1;
    if (valA > valB) return sortConfig.direction === 'asc' ? 1 : -1;
    
    if (a.sortValues.Position < b.sortValues.Position) return -1;
    if (a.sortValues.Position > b.sortValues.Position) return 1;
    return 0;
  });

  const renderSortableTH = (label, sortKey, align, title) => {
      const isActive = sortConfig.key === sortKey;
      return (
          <th title={title} onClick={() => requestSort(sortKey)} style={{ padding: '12px 10px', textAlign: align, color: '#555', cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: align === 'right' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start' }}>
                  {label}
                  <span style={{ marginLeft: '4px', fontSize: '10px', color: isActive ? '#1565c0' : 'transparent' }}>
                      {isActive && sortConfig.direction === 'desc' ? '▼' : '▲'}
                  </span>
              </div>
          </th>
      );
  };
  const renderExpandedTH = (label, sortKey, align) => {
      const isActive = expandedSortConfig.key === sortKey;
      return (
          <th onClick={() => requestExpandedSort(sortKey)} style={{ padding: '8px', textAlign: align, color: '#555', cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: align === 'right' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start' }}>
                  {label}
                  <span style={{ marginLeft: '4px', fontSize: '10px', color: isActive ? '#1565c0' : 'transparent' }}>
                      {isActive && expandedSortConfig.direction === 'desc' ? '▼' : '▲'}
                  </span>
              </div>
          </th>
      );
  };
  // ============================================================================

  if (!isAuthenticated) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', backgroundColor: '#f5f5f5', fontFamily: 'sans-serif' }}>
        <form onSubmit={handleLogin} style={{ padding: '40px', backgroundColor: '#fff', borderRadius: '8px', boxShadow: '0 4px 12px rgba(0,0,0,0.1)', textAlign: 'center', maxWidth: '320px', width: '100%' }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '15px' }}>
            <div style={{ width: '40px', height: '40px', backgroundColor: '#1565c0', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
               <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
            </div>
          </div>
          <h2 style={{ margin: '0 0 25px 0', color: '#333' }}>Trade Visualizer</h2>
          <input type="password" value={passwordInput} onChange={(e) => setPasswordInput(e.target.value)} placeholder="Enter Access Code" style={{ width: '100%', padding: '12px', marginBottom: '15px', border: '1px solid #ccc', borderRadius: '4px', boxSizing: 'border-box', fontSize: '14px' }} />
          {authError && <p style={{ color: '#d32f2f', fontSize: '13px', margin: '0 0 15px 0', fontWeight: 'bold' }}>Incorrect password.</p>}
          <button type="submit" style={{ width: '100%', padding: '12px', backgroundColor: '#1565c0', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold', fontSize: '14px', transition: 'background-color 0.2s' }}>Access Dashboard</button>
        </form>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', fontFamily: 'sans-serif' }}>
      
      {/* HEADER */}
      <div style={{ padding: '15px 20px', backgroundColor: '#f5f5f5', borderBottom: '1px solid #ddd', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '15px' }}>
        
        <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
          <h2 style={{ margin: 0 }}>Trade Visualizer</h2>
          <div style={{ borderLeft: '2px solid #ddd', height: '24px' }}></div>
          
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
            <span style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Portfolio:</span>
            <select 
              value={selectedPortfolio} 
              onChange={(e) => setSelectedPortfolio(e.target.value)}
              style={{ padding: '6px 10px', borderRadius: '4px', border: '1px solid #1565c0', outline: 'none', fontSize: '14px', fontWeight: 'bold', color: '#1565c0', backgroundColor: '#e3f2fd', cursor: 'pointer' }}>
              {portfolios.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
            <button onClick={() => setIsPortfolioModalOpen(true)} title="Manage Portfolios" style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#666', padding: '4px' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '15px', flexWrap: 'wrap' }}>
          <button onClick={() => setIsCalcModalOpen(true)} style={{ padding: '8px 12px', backgroundColor: '#2e7d32', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '13px', fontWeight: 'bold' }}>Calculator</button>
          <button onClick={() => setIsOutlookModalOpen(true)} style={{ padding: '8px 12px', backgroundColor: '#f57c00', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '13px', fontWeight: 'bold' }}>Company Outlook</button>
          <button onClick={() => setIsEntryMethodModalOpen(true)} style={{ padding: '8px 12px', backgroundColor: '#8e24aa', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '13px', fontWeight: 'bold' }}>Entry Methods</button>
          <button onClick={() => setIsFeedbackModalOpen(true)} style={{ padding: '8px 12px', backgroundColor: '#00897b', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '13px', fontWeight: 'bold' }}>Feedback Tags</button>
          <button onClick={handleExportCSV} style={{ padding: '8px 12px', backgroundColor: '#1565c0', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '13px', fontWeight: 'bold' }}>Export Journal</button>
          
          <button 
            onClick={handleDownloadHistoricalPrices} 
            disabled={isFetchingHistory} 
            style={{ padding: '8px 12px', backgroundColor: '#3949ab', color: 'white', border: 'none', borderRadius: '4px', cursor: isFetchingHistory ? 'not-allowed' : 'pointer', fontSize: '13px', fontWeight: 'bold' }}
          >
            {isFetchingHistory ? 'Downloading History...' : 'Fetch Price History'}
          </button>

          <button 
            onClick={handleCalculateAndStoreEquity} 
            disabled={isCalculatingCurve}
            style={{ padding: '8px 12px', backgroundColor: '#607d8b', color: 'white', border: 'none', borderRadius: '4px', cursor: isCalculatingCurve ? 'not-allowed' : 'pointer', fontSize: '13px', fontWeight: 'bold' }}
          >
            {isCalculatingCurve ? 'Calculating...' : 'Calculate Equity Curve'}
          </button>

          <button onClick={() => { setManualTradePortfolio(selectedPortfolio); setIsManualEntryModalOpen(true); }} style={{ padding: '8px 12px', backgroundColor: '#43a047', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '13px', fontWeight: 'bold' }}>Manual Entry</button>
          <button onClick={() => setIsUploadModalOpen(true)} style={{ padding: '8px 12px', backgroundColor: '#5c6bc0', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '13px', fontWeight: 'bold' }}>Upload Transaction</button>
          
          <div style={{ borderLeft: '2px solid #ddd', height: '24px' }}></div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', backgroundColor: '#e3f2fd', padding: '4px 8px', borderRadius: '4px', border: '1px solid #90caf9' }}>
              <label style={{ fontSize: '11px', fontWeight: 'bold', color: '#1565c0', marginRight: '6px', textTransform: 'uppercase' }}>Start Equity:</label>
              <span style={{color: '#1565c0', fontSize:'12px', fontWeight:'bold', marginRight:'2px'}}>$</span>
              <input type="number" value={accountEquity} onChange={(e) => setAccountEquity(e.target.value)} style={{ padding: '4px', borderRadius: '4px', border: '1px solid #ccc', width: '80px', outline: 'none', fontSize: '12px' }} placeholder="100000" />
              <input type="date" value={equityDate} onChange={(e) => setEquityDate(e.target.value)} style={{ marginLeft: '6px', padding: '3px', borderRadius: '4px', border: '1px solid #ccc', outline: 'none', fontSize: '11px', color: '#333' }} />
            </div>

            <div style={{ display: 'flex', alignItems: 'center' }}>
              <label style={{ fontSize: '12px', fontWeight: 'bold', color: '#555', marginRight: '6px', textTransform: 'uppercase' }}>Start:</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} style={{ padding: '6px', borderRadius: '4px', border: '1px solid #ccc' }} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <label style={{ fontSize: '12px', fontWeight: 'bold', color: '#555', marginRight: '6px', textTransform: 'uppercase' }}>End:</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} style={{ padding: '6px', borderRadius: '4px', border: '1px solid #ccc' }} />
            </div>
            <button onClick={() => { setStartDate(''); setEndDate(''); }} style={{ padding: '6px 10px', fontSize: '12px', cursor: 'pointer', backgroundColor: '#e0e0e0', border: 'none', borderRadius: '4px' }}>Clear</button>
          </div>
          <button onClick={() => setIsAuthenticated(false)} style={{ padding: '6px 12px', backgroundColor: '#f44336', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}>Lock</button>
        </div>
      </div>

      {/* PORTFOLIO MANAGER MODAL */}
      {isPortfolioModalOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ backgroundColor: '#fff', padding: '25px', borderRadius: '8px', width: '380px', boxShadow: '0 10px 30px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '2px solid #eee', paddingBottom: '10px' }}>
              <h3 style={{ margin: 0, color: '#333' }}>Manage Portfolios</h3>
              <button onClick={() => setIsPortfolioModalOpen(false)} style={{ background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer', color: '#888' }}>&times;</button>
            </div>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '15px' }}>
              <input type="text" value={newPortfolio} onChange={(e) => setNewPortfolio(e.target.value)} placeholder="E.g. TFSA, Margin..." style={{ flex: 1, padding: '8px', border: '1px solid #ccc', borderRadius: '4px', outline: 'none' }} />
              <button onClick={handleAddPortfolio} style={{ padding: '8px 12px', backgroundColor: '#1565c0', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}>Add</button>
            </div>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, maxHeight: '200px', overflowY: 'auto' }}>
              {portfolios.map((p, idx) => (
                <li key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', backgroundColor: '#f5f5f5', marginBottom: '5px', borderRadius: '4px' }}>
                  <span style={{ fontSize: '14px', color: '#333', fontWeight: p === selectedPortfolio ? 'bold' : 'normal' }}>{p} {p === selectedPortfolio && '(Active)'}</span>
                  <button onClick={() => handleRemovePortfolio(p)} style={{ background: 'none', border: 'none', color: '#d32f2f', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold' }}>&times;</button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* MISSING PRICE HISTORY MODAL */}
      {isMissingHistoryModalOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ backgroundColor: '#fff', padding: '25px', borderRadius: '8px', width: '420px', maxWidth: '90%', boxShadow: '0 10px 30px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', borderBottom: '2px solid #eee', paddingBottom: '10px' }}>
              <h3 style={{ margin: 0, color: '#d32f2f' }}>Missing Price History</h3>
              <button onClick={() => setIsMissingHistoryModalOpen(false)} style={{ background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer', color: '#888' }}>&times;</button>
            </div>
            
            <p style={{ fontSize: '13px', color: '#555', marginTop: 0, marginBottom: '15px' }}>
              Valid stocks were cached successfully. The following <b>{missingHistoryTickers.length}</b> symbol(s) were skipped because no price history could be retrieved (e.g., delisted or invalid ticker):
            </p>

            <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 20px 0', maxHeight: '220px', overflowY: 'auto' }}>
              {missingHistoryTickers.map((item, idx) => (
                <li key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', backgroundColor: '#ffebee', border: '1px solid #ffcdd2', marginBottom: '6px', borderRadius: '4px', fontSize: '13px' }}>
                  <span style={{ fontWeight: 'bold', color: '#c62828' }}>{item.ticker}</span>
                  <span style={{ color: '#666', fontSize: '12px' }}>{item.reason}</span>
                </li>
              ))}
            </ul>

            <button 
              onClick={() => setIsMissingHistoryModalOpen(false)} 
              style={{ width: '100%', padding: '10px', backgroundColor: '#1565c0', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold', fontSize: '14px' }}
            >
              Close
            </button>
          </div>
        </div>
      )}


      {/* ENTRY METHOD CONFIG MODAL */}
      {isEntryMethodModalOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ backgroundColor: '#fff', padding: '25px', borderRadius: '8px', width: '380px', boxShadow: '0 10px 30px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '2px solid #eee', paddingBottom: '10px' }}>
              <h3 style={{ margin: 0, color: '#333' }}>Manage Entry Methods</h3>
              <button onClick={() => setIsEntryMethodModalOpen(false)} style={{ background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer', color: '#888' }}>&times;</button>
            </div>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '15px' }}>
              <input type="text" value={newEntryMethod} onChange={(e) => setNewEntryMethod(e.target.value)} placeholder="E.g. Breakout, Pullback..." style={{ flex: 1, padding: '8px', border: '1px solid #ccc', borderRadius: '4px', outline: 'none' }} />
              <button onClick={handleAddEntryMethod} style={{ padding: '8px 12px', backgroundColor: '#8e24aa', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}>Add</button>
            </div>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, maxHeight: '200px', overflowY: 'auto' }}>
              {entryMethods.map((method, idx) => (
                <li key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', backgroundColor: '#f5f5f5', marginBottom: '5px', borderRadius: '4px' }}>
                  <span style={{ fontSize: '14px', color: '#333' }}>{method}</span>
                  <button onClick={() => handleRemoveEntryMethod(method)} style={{ background: 'none', border: 'none', color: '#d32f2f', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold' }}>&times;</button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* FEEDBACK CONFIG MODAL */}
      {isFeedbackModalOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ backgroundColor: '#fff', padding: '25px', borderRadius: '8px', width: '380px', boxShadow: '0 10px 30px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '2px solid #eee', paddingBottom: '10px' }}>
              <h3 style={{ margin: 0, color: '#333' }}>Manage Feedback Tags</h3>
              <button onClick={() => setIsFeedbackModalOpen(false)} style={{ background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer', color: '#888' }}>&times;</button>
            </div>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '15px' }}>
              <input type="text" value={newFeedback} onChange={(e) => setNewFeedback(e.target.value)} placeholder="E.g. FOMO, Exited Early..." style={{ flex: 1, padding: '8px', border: '1px solid #ccc', borderRadius: '4px', outline: 'none' }} />
              <button onClick={handleAddFeedback} style={{ padding: '8px 12px', backgroundColor: '#00897b', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}>Add</button>
            </div>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, maxHeight: '200px', overflowY: 'auto' }}>
              {feedbacks.map((fb, idx) => (
                <li key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', backgroundColor: '#f5f5f5', marginBottom: '5px', borderRadius: '4px' }}>
                  <span style={{ fontSize: '14px', color: '#333' }}>{fb}</span>
                  <button onClick={() => handleRemoveFeedback(fb)} style={{ background: 'none', border: 'none', color: '#d32f2f', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold' }}>&times;</button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* OUTLOOK MODAL */}
      {isOutlookModalOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ backgroundColor: '#fff', padding: '25px', borderRadius: '8px', width: '600px', maxHeight: '85vh', display: 'flex', flexDirection: 'column', boxShadow: '0 10px 30px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', borderBottom: '2px solid #eee', paddingBottom: '10px' }}>
              <h3 style={{ margin: 0, color: '#333' }}>Company Operations & Outlook</h3>
              <button onClick={() => setIsOutlookModalOpen(false)} style={{ background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer', color: '#888' }}>&times;</button>
            </div>
            <div style={{ display: 'flex', gap: '10px', marginBottom: '20px' }}>
              <input type="text" value={outlookTicker} onChange={(e) => setOutlookTicker(e.target.value.toUpperCase())} placeholder="Enter Stock Ticker (e.g. AAPL)" style={{ flex: 1, padding: '10px', border: '1px solid #ccc', borderRadius: '4px', outline: 'none', fontSize: '14px', textTransform: 'uppercase' }} />
              <button onClick={handleFetchOutlook} disabled={outlookIsFetching} style={{ padding: '10px 20px', backgroundColor: '#f57c00', color: 'white', border: 'none', borderRadius: '4px', cursor: outlookIsFetching ? 'not-allowed' : 'pointer', fontWeight: 'bold' }}>
                {outlookIsFetching ? 'Scanning...' : 'Analyze'}
              </button>
            </div>
            <div style={{ overflowY: 'auto', flex: 1, paddingRight: '5px' }}>
              {outlookResults?.error && <p style={{ color: '#d32f2f', fontWeight: 'bold', padding: '10px', backgroundColor: '#ffebee', borderRadius: '4px' }}>Failed to pull news data. Please check your internet connection and try again.</p>}
              {outlookResults?.analysis && (
                <div style={{ backgroundColor: '#e3f2fd', padding: '15px', borderRadius: '6px', border: '1px solid #90caf9', marginBottom: '20px' }}>
                  <h4 style={{ margin: '0 0 10px 0', color: '#1565c0', display: 'flex', alignItems: 'center', gap: '6px' }}>Synthesized Outlook Analysis</h4>
                  <p style={{ margin: 0, fontSize: '14px', lineHeight: '1.5', color: '#333' }}>{outlookResults.analysis}</p>
                </div>
              )}
              {outlookResults?.news && (
                <div>
                  <h4 style={{ margin: '0 0 10px 0', color: '#555' }}>Filtered Operational Headlines</h4>
                  <p style={{ fontSize: '12px', color: '#888', marginTop: '-5px', marginBottom: '15px' }}>Strictly filtering out stock prices, analyst ratings, and wall street jargon.</p>
                  {outlookResults.news.length === 0 ? (
                    <p style={{ fontSize: '13px', color: '#666' }}>No strictly operational news found recently.</p>
                  ) : (
                    <ul style={{ margin: 0, paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {outlookResults.news.map((item, idx) => (
                        <li key={idx} style={{ fontSize: '13px', color: '#444', lineHeight: '1.4' }}>
                          <a href={item.link} target="_blank" rel="noreferrer" style={{ color: '#1565c0', textDecoration: 'none', fontWeight: '500' }}>
                            {item.title.split(' - ').slice(0, -1).join(' - ') || item.title}
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* UPLOAD MODAL */}
      {isUploadModalOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ backgroundColor: '#fff', padding: '25px', borderRadius: '8px', width: '380px', boxShadow: '0 10px 30px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '2px solid #eee', paddingBottom: '10px' }}>
              <h3 style={{ margin: 0, color: '#333' }}>Upload to [{selectedPortfolio}]</h3>
              <button onClick={() => setIsUploadModalOpen(false)} style={{ background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer', color: '#888' }}>&times;</button>
            </div>
            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', color: '#555', marginBottom: '8px' }}>Select Broker Format:</label>
              <select value={uploadFormat} onChange={(e) => setUploadFormat(e.target.value)} style={{ width: '100%', padding: '10px', borderRadius: '4px', border: '1px solid #ccc', outline: 'none', fontSize: '14px', cursor: 'pointer' }}>
                <option value="Standard">Standard Format (Generic CSV)</option>
                <option value="IB">Interactive Brokers</option>
                <option value="Questrade">Questrade</option>
              </select>
            </div>
            <div style={{ marginBottom: '10px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 'bold', color: '#555', marginBottom: '8px' }}>Choose CSV File:</label>
              <input type="file" accept=".csv" onChange={handleFileUpload} style={{ width: '100%', padding: '10px', border: '1px dashed #ccc', borderRadius: '4px', cursor: 'pointer' }} />
            </div>
          </div>
        </div>
      )}

      {/* MANUAL ENTRY MODAL */}
      {isManualEntryModalOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ backgroundColor: '#fff', padding: '25px', borderRadius: '8px', width: '420px', boxShadow: '0 10px 30px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', borderBottom: '2px solid #eee', paddingBottom: '10px' }}>
              <h3 style={{ margin: 0, color: '#333' }}>Manually Record Trade</h3>
              <button onClick={() => setIsManualEntryModalOpen(false)} style={{ background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer', color: '#888' }}>&times;</button>
            </div>
            <form onSubmit={handleManualTradeSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Target Portfolio:</label>
                <select value={manualTradePortfolio} onChange={(e) => setManualTradePortfolio(e.target.value)} style={{ padding: '8px', borderRadius: '4px', border: '1px solid #ccc', width: '180px', outline: 'none' }}>
                  {portfolios.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Date:</label>
                <input type="date" value={manualTradeDate} onChange={(e) => setManualTradeDate(e.target.value)} required style={{ padding: '8px', border: '1px solid #ccc', borderRadius: '4px', width: '180px', outline: 'none', boxSizing: 'border-box' }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Ticker:</label>
                <input type="text" value={manualTradeTicker} onChange={(e) => setManualTradeTicker(e.target.value.toUpperCase())} required placeholder="e.g. AAPL" style={{ padding: '8px', border: '1px solid #ccc', borderRadius: '4px', width: '180px', outline: 'none', boxSizing: 'border-box', textTransform: 'uppercase' }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Asset Type:</label>
                <select value={manualAssetType} onChange={(e) => setManualAssetType(e.target.value)} style={{ padding: '8px', borderRadius: '4px', border: '1px solid #ccc', width: '180px', outline: 'none' }}>
                  <option value="stock">Stock / ETF</option>
                  <option value="option">Option Contract</option>
                </select>
              </div>

              {manualAssetType === 'option' && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Option Type:</label>
                    <select value={manualOptionType} onChange={(e) => setManualOptionType(e.target.value)} style={{ padding: '8px', borderRadius: '4px', border: '1px solid #ccc', width: '180px', outline: 'none' }}>
                      <option value="call">CALL</option>
                      <option value="put">PUT</option>
                    </select>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Strike Price ($):</label>
                    <input type="number" step="0.5" value={manualStrike} onChange={(e) => setManualStrike(e.target.value)} required placeholder="150.00" style={{ padding: '8px', border: '1px solid #ccc', borderRadius: '4px', width: '180px', outline: 'none', boxSizing: 'border-box' }} />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Expiration Date:</label>
                    <input type="date" value={manualExpiration} onChange={(e) => setManualExpiration(e.target.value)} required style={{ padding: '8px', border: '1px solid #ccc', borderRadius: '4px', width: '180px', outline: 'none', boxSizing: 'border-box' }} />
                  </div>
                </>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Action:</label>
                <select value={manualTradeAction} onChange={(e) => setManualTradeAction(e.target.value)} style={{ padding: '8px', border: '1px solid #ccc', borderRadius: '4px', width: '180px', outline: 'none', boxSizing: 'border-box' }}>
                  <option value="buy">BUY (Long / Cover)</option>
                  <option value="sell">SELL (Short / Exit)</option>
                </select>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Execution Price ($):</label>
                <input type="number" step="0.0001" value={manualTradePrice} onChange={(e) => setManualTradePrice(e.target.value)} required placeholder="0.00" style={{ padding: '8px', border: '1px solid #ccc', borderRadius: '4px', width: '180px', outline: 'none', boxSizing: 'border-box' }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Quantity:</label>
                <input type="number" min="1" step="1" value={manualTradeQty} onChange={(e) => setManualTradeQty(e.target.value)} required placeholder="0" style={{ padding: '8px', border: '1px solid #ccc', borderRadius: '4px', width: '180px', outline: 'none', boxSizing: 'border-box' }} />
              </div>
              {/* NEW Commission Input */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Commission ($):</label>
                <input type="number" min="0" step="0.01" value={manualTradeCommission} onChange={(e) => setManualTradeCommission(e.target.value)} placeholder="0.00" style={{ padding: '8px', border: '1px solid #ccc', borderRadius: '4px', width: '180px', outline: 'none', boxSizing: 'border-box' }} />
              </div>
              <button 
                type="submit" 
                disabled={isSubmittingTrade} 
                style={{ 
                  marginTop: '10px', 
                  padding: '10px', 
                  backgroundColor: isSubmittingTrade ? '#9e9e9e' : '#43a047', 
                  color: 'white', 
                  border: 'none', 
                  borderRadius: '4px', 
                  cursor: isSubmittingTrade ? 'not-allowed' : 'pointer', 
                  fontWeight: 'bold', 
                  fontSize: '14px' 
                }}
              >
                {isSubmittingTrade ? 'Saving...' : 'Save Trade'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* CALCULATOR MODAL */}
      {isCalcModalOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ backgroundColor: '#fff', padding: '25px', borderRadius: '8px', width: '420px', boxShadow: '0 10px 30px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', borderBottom: '2px solid #eee', paddingBottom: '10px' }}>
              <h3 style={{ margin: 0, color: '#333' }}>Position Size Calculator</h3>
              <button onClick={() => setIsCalcModalOpen(false)} style={{ background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer', color: '#888' }}>&times;</button>
            </div>
            <div style={{ display: 'flex', backgroundColor: '#f0f0f0', borderRadius: '6px', padding: '4px', marginBottom: '20px' }}>
              <button onClick={() => setCalcMode('position')} style={{ flex: 1, padding: '8px', border: 'none', borderRadius: '4px', fontSize: '13px', fontWeight: 'bold', cursor: 'pointer', backgroundColor: calcMode === 'position' ? '#fff' : 'transparent', color: calcMode === 'position' ? '#1565c0' : '#666', boxShadow: calcMode === 'position' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none', transition: 'all 0.2s' }}>By Position %</button>
              <button onClick={() => setCalcMode('risk')} style={{ flex: 1, padding: '8px', border: 'none', borderRadius: '4px', fontSize: '13px', fontWeight: 'bold', cursor: 'pointer', backgroundColor: calcMode === 'risk' ? '#fff' : 'transparent', color: calcMode === 'risk' ? '#1565c0' : '#666', boxShadow: calcMode === 'risk' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none', transition: 'all 0.2s' }}>By Risk %</button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Ticker:</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  {isFetchingPrice && <span style={{ fontSize: '11px', color: '#1565c0' }}>Fetching...</span>}
                  <input type="text" value={calcTicker} onChange={(e) => setCalcTicker(e.target.value.toUpperCase())} onBlur={handleCalcTickerBlur} placeholder="e.g. AAPL" style={{ padding: '8px', border: '1px solid #ccc', borderRadius: '4px', width: '120px', outline: 'none', textTransform: 'uppercase' }} />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Total Account Capital ($):</label>
                <input type="number" value={calcTotalCapital} onChange={(e) => setCalcTotalCapital(e.target.value)} placeholder="e.g. 10000" style={{ padding: '8px', border: '1px solid #ccc', borderRadius: '4px', width: '120px', outline: 'none' }} />
              </div>
              {calcMode === 'position' ? (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Position Allocation (%):</label>
                  <input type="number" value={calcPositionPct} onChange={(e) => setCalcPositionPct(e.target.value)} placeholder="e.g. 10" style={{ padding: '8px', border: '1px solid #ccc', borderRadius: '4px', width: '120px', outline: 'none' }} />
                </div>
              ) : (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#d32f2f' }}>Max Risk to Portfolio (%):</label>
                  <input type="number" value={calcRiskPct} onChange={(e) => setCalcRiskPct(e.target.value)} placeholder="e.g. 1.5" style={{ padding: '8px', border: '1px solid #ccc', borderRadius: '4px', width: '120px', outline: 'none' }} />
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555', marginTop: '10px' }}>Stock Entry Price ($):</label>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                  <input type="number" value={calcEntryPrice} onChange={(e) => setCalcEntryPrice(e.target.value)} placeholder="0.00" style={{ padding: '8px', border: '1px solid #ccc', borderRadius: '4px', width: '120px', outline: 'none' }} />
                  {calcHighOfDay && calcLowOfDay && (
                    <span style={{ fontSize: '11px', color: '#888', marginTop: '4px' }}>HOD: <b>${calcHighOfDay}</b> | LOD: <b>${calcLowOfDay}</b></span>
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Stop Loss Price ($):</label>
                <input type="number" value={calcStopLoss} onChange={(e) => setCalcStopLoss(e.target.value)} placeholder="0.00" style={{ padding: '8px', border: '1px solid #ccc', borderRadius: '4px', width: '120px', outline: 'none' }} />
              </div>
            </div>
            <div style={{ marginTop: '25px', padding: '15px', backgroundColor: '#f8f9fa', borderRadius: '6px', border: '1px solid #ddd' }}>
              <h4 style={{ margin: '0 0 15px 0', color: '#333', textAlign: 'center' }}>Trade Execution Plan</h4>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
                <span style={{ fontSize: '13px', color: '#555' }}>Shares to Trade:</span>
                <span style={{ fontSize: '16px', fontWeight: 'bold', color: '#1565c0' }}>{calcShares}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
                <span style={{ fontSize: '13px', color: '#555' }}>Capital Allocated:</span>
                <span style={{ fontSize: '14px', fontWeight: 'bold', color: '#333' }}>${calcCapitalAllocated.toFixed(2)} <span style={{fontSize:'12px', color:'#888', fontWeight:'normal'}}>({calcPositionAllocPct.toFixed(1)}%)</span></span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
                <span style={{ fontSize: '13px', color: '#555' }}>Total Open Risk ($):</span>
                <span style={{ fontSize: '14px', fontWeight: 'bold', color: calcOpenRiskDollar > 0 ? '#d32f2f' : '#888' }}>{calcOpenRiskDollar > 0 ? `$${calcOpenRiskDollar.toFixed(2)}` : '--'}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '13px', color: '#555' }}>Risk to Portfolio (%):</span>
                <span style={{ fontSize: '14px', fontWeight: 'bold', color: calcOpenRiskPct > 0 ? '#d32f2f' : '#888' }}>{calcOpenRiskPct > 0 ? `${calcOpenRiskPct.toFixed(2)}%` : '--'}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MAIN LAYOUT WRAPPER */}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        
        {/* LEFT SIDEBAR: Static Width */}
        <div style={{ width: '360px', flexShrink: 0, borderRight: '1px solid #ddd', overflowY: 'auto', padding: '15px', backgroundColor: '#fafafa' }}>
          {Object.keys(tickerStats).length > 0 && (
            <div style={{ marginBottom: '25px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #ddd', paddingBottom: '8px', marginBottom: '10px' }}>
                <h3 style={{ margin: 0 }}>Portfolio Summary</h3>
                
                {uniqueTickers.length > 0 && (
                  <select 
                    value={portfolioFilter} 
                    onChange={(e) => { 
                      setPortfolioFilter(e.target.value); 
                      setHistoryFilter(e.target.value); 
                      if(e.target.value === 'All') setSelectedTicker(null);
                    }} 
                    style={{ padding: '4px 8px', borderRadius: '4px', border: '1px solid #ccc', fontSize: '13px', outline: 'none', maxWidth: '120px' }}>
                    <option value="All">All Tickers</option>
                    {uniqueTickers.map(ticker => (<option key={ticker} value={ticker}>{ticker}</option>))}
                  </select>
                )}

              </div>
              <div style={{ display: 'flex', alignItems: 'center', marginBottom: '15px' }}>
                <input type="checkbox" id="showClosed" checked={showClosedPositions} onChange={(e) => setShowClosedPositions(e.target.checked)} style={{ cursor: 'pointer' }} />
                <label htmlFor="showClosed" style={{ fontSize: '13px', marginLeft: '6px', color: '#555', cursor: 'pointer', userSelect: 'none' }}>Show closed positions (Qty: 0)</label>
              </div>

              {Object.values(tickerStats)
                .filter(stat => showClosedPositions || stat.qty !== 0)
                .filter(stat => {
                   if (portfolioFilter === 'All') return true;
                   return stat.ticker === portfolioFilter;
                })
                .sort((a, b) => a.ticker.localeCompare(b.ticker) || a.positionNum - b.positionNum)
                .map(stat => {
                const totalTickerPositions = Object.values(tickerStats).filter(s => s.ticker === stat.ticker).length;
                const displayName = totalTickerPositions > 1 ? `${stat.ticker} (Trade #${stat.positionNum})` : stat.ticker;
                const isShort = stat.positionType === 'SHORT';
                
                const posWinRate = stat.tradesClosed > 0 ? ((stat.winningTrades / stat.tradesClosed) * 100).toFixed(0) : 0;
                const posLossRate = stat.tradesClosed > 0 ? ((stat.losingTrades / stat.tradesClosed) * 100).toFixed(0) : 0;
                const posPF = stat.grossLoss === 0 ? (stat.grossProfit > 0 ? 'MAX' : '0.0') : (stat.grossProfit / stat.grossLoss).toFixed(1);
                const posAvgDays = stat.sharesClosed > 0 ? (stat.totalDaysHeld / stat.sharesClosed).toFixed(1) : 0;
                
                const stopData = stopPrices[stat.id] || {};
                const stopPrice = parseFloat(stopData.current);
                const initialStop = parseFloat(stopData.initial);

                const openRisk = !isNaN(stopPrice)
                  ? (isShort ? (stopPrice - stat.avgCost) * Math.abs(stat.qty) : (stat.avgCost - stopPrice) * stat.qty)
                  : null;

                const riskPct = !isNaN(stopPrice) && stat.avgCost > 0 
                  ? (isShort ? (((stopPrice - stat.avgCost) / stat.avgCost) * 100).toFixed(2) : (((stat.avgCost - stopPrice) / stat.avgCost) * 100).toFixed(2)) 
                  : null;

                const breakEvenPrice = stat.qty !== 0 
                  ? (isShort ? (stat.avgCost + (stat.realizedPL / Math.abs(stat.qty))) : (stat.avgCost - (stat.realizedPL / stat.qty))) 
                  : null;

                const breakEvenPct = breakEvenPrice !== null && stat.currentPrice > 0 ? ((breakEvenPrice / stat.currentPrice) - 1) * 100 : null;
                const breakEvenPctStr = breakEvenPct !== null ? ` (${breakEvenPct > 0 ? '+' : ''}${breakEvenPct.toFixed(2)}%)` : '';
                
                let rMultiple = null;
                let baseRiskPctStr = '';
                if (stat.qty !== 0 && stat.firstDayAvgCost > 0 && stat.currentPrice > 0 && !isNaN(initialStop)) {
                    const riskUnit = isShort ? (initialStop - stat.firstDayAvgCost) : (stat.firstDayAvgCost - initialStop);
                    if (riskUnit > 0) {
                      rMultiple = isShort ? ((stat.avgCost - stat.currentPrice) / riskUnit).toFixed(2) : ((stat.currentPrice - stat.avgCost) / riskUnit).toFixed(2);
                      const baseRiskPct = (riskUnit / stat.firstDayAvgCost) * 100;
                      baseRiskPctStr = `<${baseRiskPct.toFixed(2)}%>`;
                    }
                }
                
                const currentPosValue = Math.abs(stat.qty) * (stat.currentPrice || stat.avgCost);
                const indPosSizePct = currentPortfolioValue > 0 ? ((currentPosValue / currentPortfolioValue) * 100).toFixed(2) + '%' : '--';

                const openHeat = !isNaN(stopPrice) && stat.currentPrice > 0 
                  ? (isShort ? (stopPrice - stat.currentPrice) * Math.abs(stat.qty) : (stat.currentPrice - stopPrice) * stat.qty) 
                  : null;

                const openHeatPctVal = currentPortfolioValue > 0 && openHeat !== null ? ((openHeat / currentPortfolioValue) * 100).toFixed(2) : '0.00';
                
                const openPLPct = stat.qty !== 0 && stat.avgCost > 0 && stat.currentPrice > 0 
                  ? (isShort ? ((stat.avgCost - stat.currentPrice) / stat.avgCost) * 100 : ((stat.currentPrice - stat.avgCost) / stat.avgCost) * 100) 
                  : 0;

                return (
                  <div key={stat.id} onClick={() => { setSelectedTicker(stat.ticker); setActiveTab('chart'); setPortfolioFilter(stat.ticker); setHistoryFilter(stat.id); }} style={{ padding: '12px', backgroundColor: '#fff', border: '1px solid #e0e0e0', borderRadius: '6px', marginBottom: '10px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', cursor: 'pointer' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold', fontSize: '16px', marginBottom: '8px' }}>
                      <span>{displayName} <span style={{fontSize: '11px', color: isShort ? '#8e24aa' : '#1565c0', fontWeight: 'bold'}}>[{isShort ? 'SHORT' : 'LONG'}]</span> <span style={{fontSize: '13px', color: '#666', fontWeight: 'normal'}}>(Qty: {stat.qty})</span></span>
                      <span>${stat.currentPrice && stat.qty !== 0 ? stat.currentPrice.toFixed(2) : '--'}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', marginBottom: '4px' }}>
                      <span style={{ color: '#555' }}>Realized P/L:</span>
                      <span style={{ color: stat.realizedPL >= 0 ? '#2e7d32' : '#d32f2f', fontWeight: '600' }}>{stat.realizedPL >= 0 ? '+' : ''}${stat.realizedPL.toFixed(2)}</span>
                    </div>
                    {stat.qty !== 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', marginBottom: '8px' }}>
                        <span style={{ color: '#555' }}>Open P/L:</span>
                        <span style={{ color: stat.openPL >= 0 ? '#2e7d32' : '#d32f2f', fontWeight: '600' }}>{stat.openPL >= 0 ? '+' : ''}${stat.openPL.toFixed(2)} ({openPLPct >= 0 ? '+' : ''}{openPLPct.toFixed(2)}%)</span>
                      </div>
                    )}
                    {stat.qty !== 0 && (
                      <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px dashed #eee' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '4px' }}>
                          <span style={{ color: '#555' }}>Avg Entry Price:</span>
                          <span style={{ color: '#1565c0', fontWeight: 'bold' }}>${stat.avgCost.toFixed(2)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '4px' }}>
                          <span style={{ color: '#555' }}>Pos Size:</span>
                          <span style={{ color: '#333', fontWeight: 'bold' }}>{indPosSizePct}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '4px' }}>
                          <span style={{ color: '#555' }}>Break-Even Price:</span>
                          <span style={{ color: '#1565c0', fontWeight: 'bold' }}>${breakEvenPrice.toFixed(2)}{breakEvenPctStr}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '4px' }}>
                          <span style={{ color: '#555' }}>R Multiple {baseRiskPctStr}:</span>
                          <span style={{ color: rMultiple > 0 ? '#2e7d32' : (rMultiple < 0 ? '#d32f2f' : '#333'), fontWeight: 'bold' }}>{rMultiple !== null ? `${rMultiple}R` : '--'}</span>
                        </div>

                        {/* CONTRACT PRICE MANUAL OVERRIDE (ONLY FOR OPTIONS) */}
                        {isOptionTicker(stat.ticker) && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px', marginBottom: '4px' }}>
                            <span style={{ color: '#555' }}>Contract Price:</span>
                            <div style={{ position: 'relative' }}>
                              <span style={{ position: 'absolute', left: '6px', top: '50%', transform: 'translateY(-50%)', color: '#888', fontSize: '12px' }}>$</span>
                              <input 
                                type="number" 
                                step="0.05" 
                                value={manualOptionPrices[stat.id] !== undefined ? manualOptionPrices[stat.id] : (stat.currentPrice || '')} 
                                onChange={(e) => handleManualPriceChange(stat.id, e.target.value)} 
                                onClick={(e) => e.stopPropagation()} 
                                style={{ width: '80px', padding: '2px 4px 2px 16px', border: '1px solid #ccc', borderRadius: '4px', fontSize: '13px', outline: 'none' }} 
                                placeholder="0.00" 
                              />
                            </div>
                          </div>
                        )}
                                                
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px', marginBottom: '4px' }}>
                          <span style={{ color: '#555' }}>Initial Stop:</span>
                          <div style={{ position: 'relative' }}>
                            <span style={{ position: 'absolute', left: '6px', top: '50%', transform: 'translateY(-50%)', color: '#888', fontSize: '12px' }}>$</span>
                            <input type="number" step="0.01" value={stopData.initial || ''} onChange={(e) => handleStopChange(stat.id, 'initial', e.target.value)} onBlur={() => syncStopData(stat.id)} onKeyDown={(e) => { if (e.key === 'Enter') { syncStopData(stat.id); e.target.blur(); } }} onClick={(e) => e.stopPropagation()} style={{ width: '80px', padding: '2px 4px 2px 16px', border: '1px solid #ccc', borderRadius: '4px', fontSize: '13px', outline: 'none' }} placeholder="0.00" />
                          </div>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px', marginBottom: '4px' }}>
                          <span style={{ color: '#555' }}>Stop Price:</span>
                          <div style={{ position: 'relative' }}>
                            <span style={{ position: 'absolute', left: '6px', top: '50%', transform: 'translateY(-50%)', color: '#888', fontSize: '12px' }}>$</span>
                            <input type="number" step="0.01" value={stopData.current || ''} onChange={(e) => handleStopChange(stat.id, 'current', e.target.value)} onBlur={() => syncStopData(stat.id)} onKeyDown={(e) => { if (e.key === 'Enter') { syncStopData(stat.id); e.target.blur(); } }} onClick={(e) => e.stopPropagation()} style={{ width: '80px', padding: '2px 4px 2px 16px', border: '1px solid #ccc', borderRadius: '4px', fontSize: '13px', outline: 'none' }} placeholder="0.00" />
                          </div>
                        </div>

                        {openRisk !== null && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginTop: '4px' }}>
                            <span style={{ color: '#555' }}>Risk:</span>
                            <span style={{ color: openRisk > 0 ? '#d32f2f' : '#2e7d32', fontWeight: 'bold' }}>${openRisk.toFixed(2)} ({riskPct}%)</span>
                          </div>
                        )}
                        {openHeat !== null && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginTop: '4px' }}>
                            <span style={{ color: '#555' }}>Open Heat %:</span>
                            <span style={{ color: '#1565c0', fontWeight: 'bold' }}>${openHeat.toFixed(2)} ({openHeatPctVal}%)</span>
                          </div>
                        )}
                      </div>
                    )}
                    {stat.tradesClosed > 0 && (
                      <div style={{ backgroundColor: '#f5f5f5', padding: '6px', borderRadius: '4px', display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#555', fontWeight: 'bold', marginTop: '8px' }}>
                        <span>W/L: {posWinRate}% / {posLossRate}%</span><span>PF: {posPF}</span><span>HELD: {posAvgDays}d</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', borderBottom: '2px solid #ddd', paddingBottom: '8px' }}>
            <h3 style={{ margin: '0' }}>Trade History</h3>
            {uniqueTickers.length > 0 && (
              <select value={historyFilter} onChange={(e) => { const val = e.target.value; setHistoryFilter(val); setPortfolioFilter(val.includes('-') ? val.split('-')[0] : val); }} style={{ padding: '4px 8px', borderRadius: '4px', border: '1px solid #ccc', fontSize: '13px', outline: 'none', maxWidth: '140px' }}>
                <option value="All">All Tickers</option>
                {uniqueTickers.map(ticker => {
                  const cycles = Object.values(tickerStats).filter(s => s.ticker === ticker);
                  if (cycles.length <= 1) {
                    return <option key={ticker} value={ticker}>{ticker}</option>;
                  }
                  return (
                    <optgroup key={ticker} label={ticker}>
                      <option value={ticker}>All {ticker}</option>
                      {cycles.map(c => (
                        <option key={c.id} value={c.id}>{c.ticker} #{c.positionNum} ({c.qty !== 0 ? (c.positionType === 'SHORT' ? 'SHORT' : 'OPEN') : 'CLOSED'})</option>
                      ))}
                    </optgroup>
                  );
                })}
              </select>
            )}
          </div>
          
          {trades.length === 0 ? <p style={{ color: '#888' }}>No trades found for this period.</p> : null}
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {analyzedTrades
              .slice() 
              .reverse() 
              .filter(trade => {
                if (historyFilter === 'All') return true;
                if (historyFilter.includes('-')) {
                  return `${trade.ticker}-${trade.positionNum}` === historyFilter;
                }
                return trade.ticker === historyFilter;
              })
              .map((trade, index) => {
                const isSelected = selectedTicker === trade.ticker;
                const colorIdx = (trade.positionNum - 1) % CYCLE_COLORS.length;
                
                const bgColor = CYCLE_COLORS[colorIdx].bg;
                const borderColor = CYCLE_COLORS[colorIdx].border;
                
                return (
                  <li key={trade.id || index} 
                      onClick={() => { setSelectedTicker(trade.ticker); setActiveTab('chart'); setPortfolioFilter(trade.ticker); setHistoryFilter(`${trade.ticker}-${trade.positionNum}`); }} 
                      style={{ 
                        padding: '12px', 
                        marginBottom: '8px', 
                        cursor: 'pointer', 
                        borderRadius: '6px', 
                        transition: 'all 0.2s', 
                        backgroundColor: bgColor, 
                        border: `1px solid ${borderColor}`,
                        boxShadow: isSelected ? `0 2px 8px rgba(0,0,0,0.15), inset 4px 0 0 ${borderColor}` : 'none'
                      }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold' }}>
                      <span>{trade.ticker} <span style={{fontSize: '11px', color: '#888', fontWeight: 'normal'}}>#{trade.positionNum}</span></span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ color: trade['buy/sell'] === 'buy' ? '#26a69a' : '#ef5350' }}>{trade['buy/sell'].toUpperCase()}</span>
                        {/* DELETE BUTTON */}
                        <button 
                          onClick={(e) => handleDeleteTrade(trade.id, e)} 
                          title="Delete Trade"
                          style={{ background: 'none', border: 'none', color: '#d32f2f', cursor: 'pointer', fontSize: '14px', fontWeight: 'bold', padding: '0 2px' }}
                        >
                          &times;
                        </button>
                      </div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: '#666', marginTop: '6px' }}>
                      <span>{trade.formattedDate}</span><span>{trade.quantity} @ ${trade.price.toFixed(2)}</span>
                    </div>
                  </li>
                );
            })}
          </ul>
        </div>

        {/* RIGHT CONTENT AREA: 20% / 60% / 20% Strict Flex Layout */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: '#fff', overflow: 'hidden' }}>
          
          {/* AREA 1: TOP 20% - Analytics Dashboard */}
          <div style={{ height: '20%', flexShrink: 0, padding: '15px 20px', overflowY: 'auto', borderBottom: '1px solid #ddd', boxSizing: 'border-box' }}>
            {statsArray.length > 0 && (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                
                <div title="Starting Cash + Net Realized P/L + Total Open P/L" style={{ flex: 1, minWidth: '130px', padding: '8px', backgroundColor: '#eceff1', borderRadius: '6px', border: '1px solid #cfd8dc', cursor: 'help' }}>
                  <div style={{ fontSize: '10px', color: '#37474f', textTransform: 'uppercase', fontWeight: 'bold' }}>Current Portfolio</div>
                  <div style={{ fontSize: '16px', fontWeight: 'bold', color: '#263238' }}>{currentPortfolioValue > 0 ? `$${currentPortfolioValue.toFixed(2)}` : '--'}</div>
                </div>

                <div title="Gross Profit divided by Gross Loss across all closed trades." style={{ flex: 1, minWidth: '100px', padding: '8px', backgroundColor: '#f8f9fa', borderRadius: '6px', border: '1px solid #e0e0e0', cursor: 'help' }}>
                  <div style={{ fontSize: '10px', color: '#666', textTransform: 'uppercase', fontWeight: 'bold' }}>Profit Factor</div>
                  <div style={{ fontSize: '14px', fontWeight: 'bold', color: profitFactor > 1 || profitFactor === 'MAX' ? '#2e7d32' : '#d32f2f' }}>{profitFactor}</div>
                </div>
                <div title="Percentage of closed cycles that resulted in >0.5% profit or <-0.5% loss." style={{ flex: 1, minWidth: '110px', padding: '8px', backgroundColor: '#f8f9fa', borderRadius: '6px', border: '1px solid #e0e0e0', cursor: 'help' }}>
                  <div style={{ fontSize: '10px', color: '#666', textTransform: 'uppercase', fontWeight: 'bold' }}>Win / Loss Rate</div>
                  <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#333' }}>
                    <span style={{ color: winRate >= 50 ? '#2e7d32' : '#333' }}>{winRate}%</span>
                    <span style={{ fontSize: '12px', color: '#ccc', margin: '0 4px' }}>|</span>
                    <span style={{ color: '#d32f2f' }}>{lossRate}%</span>
                  </div>
                </div>
                <div title="Total realized profit minus total realized loss." style={{ flex: 1, minWidth: '110px', padding: '8px', backgroundColor: '#f8f9fa', borderRadius: '6px', border: '1px solid #e0e0e0', cursor: 'help' }}>
                  <div style={{ fontSize: '10px', color: '#666', textTransform: 'uppercase', fontWeight: 'bold' }}>Net Realized P/L</div>
                  <div style={{ fontSize: '14px', fontWeight: 'bold', color: totalRealizedPL >= 0 ? '#2e7d32' : '#d32f2f' }}>{totalRealizedPL >= 0 ? '+' : '-'}${Math.abs(totalRealizedPL).toFixed(2)}</div>
                </div>
                <div title="Total capital currently deployed in open positions as a percentage of your Account Equity." style={{ flex: 1, minWidth: '110px', padding: '8px', backgroundColor: '#e8f5e9', borderRadius: '6px', border: '1px solid #c8e6c9', cursor: 'help' }}>
                  <div style={{ fontSize: '10px', color: '#2e7d32', textTransform: 'uppercase', fontWeight: 'bold' }}>Total Invested</div>
                  <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#2e7d32' }}>
                    ${totalInvested.toFixed(0)} <span style={{fontSize: '10px', fontWeight: 'normal'}}>({totalPosPct}%)</span>
                  </div>
                </div>
                <div title="Amount of open equity at risk relative to stop prices." style={{ flex: 1, minWidth: '110px', padding: '8px', backgroundColor: '#e3f2fd', borderRadius: '6px', border: '1px solid #bbdefb', cursor: 'help' }}>
                  <div style={{ fontSize: '10px', color: '#1565c0', textTransform: 'uppercase', fontWeight: 'bold' }}>Total Open Heat</div>
                  <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#1565c0' }}>
                    {totalOpenHeat >= 0 ? '+' : '-'}${Math.abs(totalOpenHeat).toFixed(2)} <span style={{fontSize: '10px', fontWeight: 'normal'}}>({totalOpenHeatPct}%)</span>
                  </div>
                </div>
                <div title="Amount of initial capital at risk relative to stop prices." style={{ flex: 1, minWidth: '110px', padding: '8px', backgroundColor: '#fff3e0', borderRadius: '6px', border: '1px solid #ffe0b2', cursor: 'help' }}>
                  <div style={{ fontSize: '10px', color: '#e65100', textTransform: 'uppercase', fontWeight: 'bold' }}>Total Open Risk</div>
                  <div style={{ fontSize: '14px', fontWeight: 'bold', color: totalOpenRisk > 0 ? '#d32f2f' : '#2e7d32' }}>
                    {totalOpenRisk >= 0 ? '' : '-'}${Math.abs(totalOpenRisk).toFixed(2)} <span style={{fontSize: '10px', fontWeight: 'normal'}}>({globalRiskPct}%)</span>
                  </div>
                </div>

                {/* Row 2: Advanced Stats */}
                <div style={{ flexBasis: '100%', height: '0' }}></div> 
                
                <div title="The largest peak-to-trough drop in your cumulative realized P/L." style={{ flex: 1, minWidth: '110px', padding: '8px', backgroundColor: '#ffebee', borderRadius: '6px', border: '1px solid #ffcdd2', cursor: 'help' }}>
                  <div style={{ fontSize: '10px', color: '#c62828', textTransform: 'uppercase', fontWeight: 'bold' }}>Max Drawdown</div>
                  <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#c62828' }}>-${Math.abs(advancedStats.maxDD).toFixed(2)}</div>
                </div>
                <div title="Average percentage profit across winning cycles (P/L > 0.5%)." style={{ flex: 1, minWidth: '110px', padding: '8px', backgroundColor: '#f8f9fa', borderRadius: '6px', border: '1px solid #e0e0e0', cursor: 'help' }}>
                  <div style={{ fontSize: '10px', color: '#666', textTransform: 'uppercase', fontWeight: 'bold' }}>Avg Win P/L%</div>
                  <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#2e7d32' }}>+{avgWinPLPct.toFixed(2)}%</div>
                </div>
                <div title="Average percentage loss across losing cycles (P/L < -0.5%)." style={{ flex: 1, minWidth: '110px', padding: '8px', backgroundColor: '#f8f9fa', borderRadius: '6px', border: '1px solid #e0e0e0', cursor: 'help' }}>
                  <div style={{ fontSize: '10px', color: '#666', textTransform: 'uppercase', fontWeight: 'bold' }}>Avg Loss P/L%</div>
                  <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#d32f2f' }}>{avgLossPLPct === 0 ? '0.00' : avgLossPLPct.toFixed(2)}%</div>
                </div>
                <div title="Average number of days positions were held before closing." style={{ flex: 1, minWidth: '100px', padding: '8px', backgroundColor: '#f8f9fa', borderRadius: '6px', border: '1px solid #e0e0e0', cursor: 'help' }}>
                  <div style={{ fontSize: '10px', color: '#666', textTransform: 'uppercase', fontWeight: 'bold' }}>Avg Hold (All)</div>
                  <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#333' }}>{globalAvgDaysHeld} d</div>
                </div>
                <div title="Average days held for trades that closed in profit (> 0.5%)." style={{ flex: 1, minWidth: '100px', padding: '8px', backgroundColor: '#f8f9fa', borderRadius: '6px', border: '1px solid #e0e0e0', cursor: 'help' }}>
                  <div style={{ fontSize: '10px', color: '#666', textTransform: 'uppercase', fontWeight: 'bold' }}>Hold (Wins)</div>
                  <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#2e7d32' }}>{advancedStats.avgWinDays} d</div>
                </div>
                <div title="Average days held for trades that closed at a loss (< -0.5%)." style={{ flex: 1, minWidth: '100px', padding: '8px', backgroundColor: '#f8f9fa', borderRadius: '6px', border: '1px solid #e0e0e0', cursor: 'help' }}>
                  <div style={{ fontSize: '10px', color: '#666', textTransform: 'uppercase', fontWeight: 'bold' }}>Hold (Losses)</div>
                  <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#d32f2f' }}>{advancedStats.avgLossDays} d</div>
                </div>
                <div title="Longest consecutive streak of winning trades (W) and losing trades (L) exceeding ±0.5%." style={{ flex: 1, minWidth: '100px', padding: '8px', backgroundColor: '#f8f9fa', borderRadius: '6px', border: '1px solid #e0e0e0', cursor: 'help' }}>
                  <div style={{ fontSize: '10px', color: '#666', textTransform: 'uppercase', fontWeight: 'bold' }}>Max Streaks</div>
                  <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#333' }}>
                    <span style={{ color: '#2e7d32' }}>{advancedStats.maxWinStreak}W</span> / <span style={{ color: '#d32f2f' }}>{advancedStats.maxLossStreak}L</span>
                  </div>
                </div>

              </div>
            )}
          </div>

          {/* AREA 2: MIDDLE 60% - Main Content (Chart/Table) */}
          <div style={{ height: '60%', flexShrink: 0, display: 'flex', flexDirection: 'column', padding: '0 20px', boxSizing: 'border-box', overflow: 'hidden' }}>
            
            {/* TAB NAVIGATION */}
            <div style={{ display: 'flex', borderBottom: '1px solid #ddd', marginTop: '10px', marginBottom: '10px', flexShrink: 0 }}>
              <button onClick={() => setActiveTab('chart')} style={{ padding: '8px 16px', border: 'none', borderBottom: activeTab === 'chart' ? '3px solid #1565c0' : '3px solid transparent', backgroundColor: 'transparent', cursor: 'pointer', fontWeight: activeTab === 'chart' ? 'bold' : 'normal', color: activeTab === 'chart' ? '#1565c0' : '#555', fontSize: '14px' }}>Chart View</button>
              <button onClick={() => setActiveTab('equityCurve')} style={{ padding: '8px 16px', border: 'none', borderBottom: activeTab === 'equityCurve' ? '3px solid #1565c0' : '3px solid transparent', backgroundColor: 'transparent', cursor: 'pointer', fontWeight: activeTab === 'equityCurve' ? 'bold' : 'normal', color: activeTab === 'equityCurve' ? '#1565c0' : '#555', fontSize: '14px' }}>Equity Curve</button>
              <button onClick={() => setActiveTab('table')} style={{ padding: '8px 16px', border: 'none', borderBottom: activeTab === 'table' ? '3px solid #1565c0' : '3px solid transparent', backgroundColor: 'transparent', cursor: 'pointer', fontWeight: activeTab === 'table' ? 'bold' : 'normal', color: activeTab === 'table' ? '#1565c0' : '#555', fontSize: '14px' }}>Table View</button>
              <button onClick={() => setActiveTab('monthly')} style={{ padding: '8px 16px', border: 'none', borderBottom: activeTab === 'monthly' ? '3px solid #1565c0' : '3px solid transparent', backgroundColor: 'transparent', cursor: 'pointer', fontWeight: activeTab === 'monthly' ? 'bold' : 'normal', color: activeTab === 'monthly' ? '#1565c0' : '#555', fontSize: '14px' }}>Monthly View</button>
            </div>

            {/* TAB: CHART */}
            <div style={{ display: activeTab === 'chart' ? 'flex' : 'none', flexDirection: 'column', flex: 1, overflow: 'hidden', paddingBottom: '15px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexShrink: 0, flexWrap: 'wrap', gap: '10px' }}>
                <h3 style={{ margin: 0, fontSize: '16px' }}>{selectedTicker ? `${selectedTicker} Daily Chart` : 'Select a trade to view the chart'}</h3>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '12px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer', color: '#8e24aa', fontWeight: 'bold' }}>
                    <input type="checkbox" checked={showEMA9} onChange={(e) => setShowEMA9(e.target.checked)} />
                    9 EMA
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer', color: '#f57c00', fontWeight: 'bold' }}>
                    <input type="checkbox" checked={showEMA21} onChange={(e) => setShowEMA21(e.target.checked)} />
                    21 EMA
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer', color: '#1565c0', fontWeight: 'bold' }}>
                    <input type="checkbox" checked={showSMA50} onChange={(e) => setShowSMA50(e.target.checked)} />
                    50 MA
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer', color: '#d32f2f', fontWeight: 'bold' }}>
                    <input type="checkbox" checked={showSMA200} onChange={(e) => setShowSMA200(e.target.checked)} />
                    200 MA
                  </label>
                </div>
              </div>
              <div style={{ flex: 1, position: 'relative' }}>
                <div ref={chartContainerRef} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, border: '1px solid #ddd', borderRadius: '4px' }} />
              </div>
            </div>


            {/* TAB: EQUITY CURVE */}
            <div style={{ display: activeTab === 'equityCurve' ? 'flex' : 'none', flexDirection: 'column', flex: 1, overflow: 'hidden', paddingBottom: '15px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexShrink: 0 }}>
                <h3 style={{ margin: 0, fontSize: '16px' }}>Portfolio Equity Curve Over Time</h3>
              </div>
              <div style={{ flex: 1, position: 'relative' }}>
                <div ref={equityChartContainerRef} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, border: '1px solid #ddd', borderRadius: '4px' }} />
              </div>
            </div>

            {/* TAB: TABLE */}
            <div style={{ display: activeTab === 'table' ? 'block' : 'none', flex: 1, overflowY: 'auto' }}>
              <div style={{ display: 'flex', gap: '15px', marginBottom: '15px', padding: '10px', backgroundColor: '#f8f9fa', borderRadius: '6px', border: '1px solid #ddd' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Search Ticker:</label>
                  <input type="text" value={tablePositionFilter} onChange={(e) => setTablePositionFilter(e.target.value)} placeholder="e.g. AAPL" style={{ padding: '6px', borderRadius: '4px', border: '1px solid #ccc', fontSize: '13px', outline: 'none', width: '120px' }} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <label style={{ fontSize: '13px', fontWeight: 'bold', color: '#555' }}>Status:</label>
                  <select value={tableStatusFilter} onChange={(e) => setTableStatusFilter(e.target.value)} style={{ padding: '6px', borderRadius: '4px', border: '1px solid #ccc', fontSize: '13px', outline: 'none' }}>
                    <option value="All">All Positions</option>
                    <option value="OPEN">Open Only</option>
                    <option value="CLOSED">Closed Only</option>
                  </select>
                </div>
              </div>

              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px', minWidth: '950px' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f8f9fa', borderBottom: '2px solid #ddd', borderTop: '1px solid #ddd', position: 'sticky', top: 0, zIndex: 10 }}>
                    {renderSortableTH('Position', 'Position', 'left')}
                    {renderSortableTH('Status', 'Status', 'center')}
                    {renderSortableTH('Qty', 'Qty', 'right')}
                    {renderSortableTH('Avg Entry', 'AvgEntry', 'right')}
                    {renderSortableTH('Current Price', 'CurrentPrice', 'right')}
                    {renderSortableTH('Pos %', 'PosPct', 'right', 'Percentage of Account Equity allocated to this position.')}
                    {renderSortableTH('Realized P/L', 'RealizedPL', 'right')}
                    {renderSortableTH('Open P/L', 'OpenPL', 'right')}
                    {renderSortableTH('Open P/L %', 'OpenPLPct', 'right')}
                    {renderSortableTH('Break-Even', 'BreakEven', 'right')}
                    {renderSortableTH('R Multiple', 'RMultiple', 'right')}
                    {renderSortableTH('W/L % / PF', 'WinLossPF', 'center')}
                    {renderSortableTH('Days Held', 'DaysHeld', 'right')}
                    {renderSortableTH('Initial Stop', 'InitialStop', 'right')}
                    {renderSortableTH('Stop Price', 'StopPrice', 'right')}
                    {renderSortableTH('Open Risk', 'OpenRisk', 'right')}
                    {renderSortableTH('Open Heat', 'OpenHeat', 'right')}
                  </tr>
                </thead>
                <tbody>
                  {tableData.map((row, index) => {
                      const stat = row.statObj;
                      const isClosed = row.isClosed;
                      const isShort = row.isShort;
                      
                      const displayWinRate = stat.tradesClosed > 0 ? row.posWinRate.toFixed(0) + '%' : '--';
                      const displayLossRate = stat.tradesClosed > 0 ? row.posLossRate.toFixed(0) + '%' : '--';
                      const displayPF = stat.grossLoss === 0 ? (stat.grossProfit > 0 ? 'MAX' : '--') : row.posPF.toFixed(1);
                      
                      let displayDaysHeld = '--';
                      if (isClosed && stat.sharesClosed > 0) { displayDaysHeld = row.daysHeldNum.toFixed(1); } 
                      else if (!isClosed && stat.qty !== 0) { displayDaysHeld = row.daysHeldNum.toFixed(1); }
                      
                      const tablePosSizePctStr = !isClosed && currentPortfolioValue > 0 ? row.tablePosSizePctNum.toFixed(2) + '%' : '--';
                      
                      const breakEvenPctStr = row.breakEvenPct !== null ? ` (${row.breakEvenPct > 0 ? '+' : ''}${row.breakEvenPct.toFixed(2)}%)` : '';

                      let baseRiskPctStr = '';
                      if (!isClosed && stat.firstDayAvgCost > 0 && stat.currentPrice > 0 && !isNaN(row.initialStop)) {
                          const riskUnit = isShort ? (row.initialStop - stat.firstDayAvgCost) : (stat.firstDayAvgCost - row.initialStop);
                          if (riskUnit > 0) {
                            const baseRiskPct = (riskUnit / stat.firstDayAvgCost) * 100;
                            baseRiskPctStr = `<${baseRiskPct.toFixed(2)}%>`;
                          }
                      }

                      return (
                        <tr key={stat.id} style={{ borderBottom: '1px solid #eee', backgroundColor: index % 2 === 0 ? '#fff' : '#fafafa', transition: 'background-color 0.2s', cursor: 'pointer' }} onClick={() => { setSelectedTicker(stat.ticker); setActiveTab('chart'); setPortfolioFilter(stat.ticker); setHistoryFilter(stat.id); }} onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#f1f8ff'} onMouseLeave={(e) => e.currentTarget.style.backgroundColor = index % 2 === 0 ? '#fff' : '#fafafa'}>
                          <td style={{ padding: '12px 10px', fontWeight: 'bold' }}>{row.displayName}</td>
                          <td style={{ padding: '12px 10px', textAlign: 'center' }}>
                            <span style={{ padding: '3px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: 'bold', backgroundColor: isClosed ? '#e0e0e0' : (isShort ? '#f3e5f5' : '#bbdefb'), color: isClosed ? '#666' : (isShort ? '#7b1fa2' : '#1565c0') }}>
                              {isClosed ? 'CLOSED' : (isShort ? 'SHORT' : 'LONG')}
                            </span>
                          </td>
                          <td style={{ padding: '12px 10px', textAlign: 'right', fontWeight: 'bold', color: stat.qty < 0 ? '#8e24aa' : '#333' }}>{stat.qty}</td>
                          <td style={{ padding: '12px 10px', textAlign: 'right', color: '#333', fontWeight: 'bold' }}>{isClosed ? '--' : '$' + stat.avgCost.toFixed(2)}</td>
                          <td style={{ padding: '12px 10px', textAlign: 'right', color: '#1565c0', fontWeight: 'bold' }}>
                            {isClosed || !stat.currentPrice ? '--' : '$' + stat.currentPrice.toFixed(2)}
                          </td>
                          <td style={{ padding: '12px 10px', textAlign: 'right', color: '#333' }}>{tablePosSizePctStr}</td>
                          <td style={{ padding: '12px 10px', textAlign: 'right', color: stat.realizedPL >= 0 ? '#2e7d32' : '#d32f2f', fontWeight: 'bold' }}>{stat.realizedPL >= 0 ? '+' : ''}{stat.realizedPL === 0 ? '--' : '$' + stat.realizedPL.toFixed(2)}</td>
                          <td style={{ padding: '12px 10px', textAlign: 'right', color: stat.openPL >= 0 ? '#2e7d32' : '#d32f2f', fontWeight: 'bold' }}>{isClosed ? '--' : (stat.openPL >= 0 ? '+' : '') + '$' + stat.openPL.toFixed(2)}</td>
                          <td style={{ padding: '12px 10px', textAlign: 'right', color: row.openPLPct >= 0 ? '#2e7d32' : '#d32f2f', fontWeight: 'bold' }}>{isClosed ? '--' : (row.openPLPct >= 0 ? '+' : '') + row.openPLPct.toFixed(2) + '%'}</td>
                          <td style={{ padding: '12px 10px', textAlign: 'right', color: '#333', fontWeight: 'bold' }}>{isClosed ? '--' : '$' + row.breakEvenPrice.toFixed(2) + breakEvenPctStr}</td>
                          <td style={{ padding: '12px 10px', textAlign: 'right', color: row.rMultipleNum > 0 ? '#2e7d32' : (row.rMultipleNum < 0 ? '#d32f2f' : '#333'), fontWeight: 'bold', whiteSpace: 'nowrap' }}>{isClosed ? '--' : (row.rMultipleNum !== null ? <>{baseRiskPctStr} {row.rMultipleNum.toFixed(2)}R</> : '--')}</td>
                          <td style={{ padding: '12px 10px', textAlign: 'center', color: '#555' }}>{displayWinRate}/{displayLossRate} / {displayPF}</td>
                          <td style={{ padding: '12px 10px', textAlign: 'right', color: '#333' }}>{displayDaysHeld}</td>
                          <td style={{ padding: '8px 10px', textAlign: 'right' }}>
                            {isClosed ? '--' : (
                              <input type="number" step="0.01" value={row.stopData.initial || ''} onChange={(e) => handleStopChange(stat.id, 'initial', e.target.value)} onBlur={() => syncStopData(stat.id)} onKeyDown={(e) => { if (e.key === 'Enter') { syncStopData(stat.id); e.target.blur(); } }} onClick={(e) => e.stopPropagation()} style={{ width: '70px', padding: '4px 6px', border: '1px solid #ccc', borderRadius: '4px', fontSize: '13px', outline: 'none', textAlign: 'right' }} placeholder="0.00" />
                            )}
                          </td>
                          <td style={{ padding: '8px 10px', textAlign: 'right' }}>
                            {isClosed ? '--' : (
                              <input type="number" step="0.01" value={row.stopData.current || ''} onChange={(e) => handleStopChange(stat.id, 'current', e.target.value)} onBlur={() => syncStopData(stat.id)} onKeyDown={(e) => { if (e.key === 'Enter') { syncStopData(stat.id); e.target.blur(); } }} onClick={(e) => e.stopPropagation()} style={{ width: '70px', padding: '4px 6px', border: '1px solid #ccc', borderRadius: '4px', fontSize: '13px', outline: 'none', textAlign: 'right' }} placeholder="0.00" />
                            )}
                          </td>
                          <td style={{ padding: '12px 10px', textAlign: 'right', color: row.openRisk === null ? '#aaa' : (row.openRisk > 0 ? '#d32f2f' : '#2e7d32'), fontWeight: 'bold' }}>{isClosed ? '--' : (row.openRisk !== null ? `$${row.openRisk.toFixed(2)}` : 'Set Stop')}</td>
                          <td style={{ padding: '12px 10px', textAlign: 'right', color: '#333', fontWeight: 'bold' }}>{isClosed ? '--' : (row.openHeat !== null ? `$${row.openHeat.toFixed(2)}` : 'Set Stop')}</td>
                        </tr>
                      );
                  })}
                </tbody>
              </table>
            </div>

            {/* TAB: MONTHLY */}
            <div style={{ display: activeTab === 'monthly' ? 'block' : 'none', flex: 1, overflowY: 'auto' }}>
              {Object.keys(monthlyStats).length === 0 ? (
                <p style={{ color: '#888', padding: '20px' }}>No closed trades available to calculate monthly analytics.</p>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px', minWidth: '800px' }}>
                  <thead>
                    <tr style={{ backgroundColor: '#f8f9fa', borderBottom: '2px solid #ddd', borderTop: '1px solid #ddd', position: 'sticky', top: 0, zIndex: 10 }}>
                      <th style={{ padding: '12px 10px', textAlign: 'left', color: '#555' }}>Month</th>
                      <th style={{ padding: '12px 10px', textAlign: 'right', color: '#555' }}>Trades Closed</th>
                      <th style={{ padding: '12px 10px', textAlign: 'right', color: '#555' }}>Win Rate</th>
                      <th style={{ padding: '12px 10px', textAlign: 'right', color: '#555' }}>Loss Rate</th>
                      <th style={{ padding: '12px 10px', textAlign: 'right', color: '#555' }}>Profit Factor</th>
                      <th style={{ padding: '12px 10px', textAlign: 'right', color: '#555' }}>Gross Profit</th>
                      <th style={{ padding: '12px 10px', textAlign: 'right', color: '#555' }}>Gross Loss</th>
                      <th style={{ padding: '12px 10px', textAlign: 'right', color: '#555' }}>Net Realized P/L</th>
                      <th style={{ padding: '12px 10px', textAlign: 'right', color: '#555' }}>End of Month Equity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.values(monthlyStats)
                      .sort((a, b) => b.monthKey.localeCompare(a.monthKey))
                      .map((stat, index) => {
                        const monthWinRate = stat.tradesClosed > 0 ? ((stat.winningTrades / stat.tradesClosed) * 100).toFixed(1) + '%' : '0.0%';
                        const monthLossRate = stat.tradesClosed > 0 ? ((stat.losingTrades / stat.tradesClosed) * 100).toFixed(1) + '%' : '0.0%';
                        const monthPF = stat.grossLoss === 0 ? (stat.grossProfit > 0 ? 'MAX' : '0.00') : (stat.grossProfit / stat.grossLoss).toFixed(2);
                        
                        // PULL END OF MONTH EQUITY DIRECTLY FROM DB:
                        // Find all days in the DB curve that match this month (e.g. "2024-09") and grab the last one.
                        const monthDbData = dbEquityCurve.filter(d => d.time.startsWith(stat.monthKey));
                        const eomEquityFromDB = monthDbData.length > 0 
                          ? monthDbData[monthDbData.length - 1].value 
                          : null;
                        
                        return (
                          <React.Fragment key={stat.monthKey}>
                            <tr style={{ borderBottom: '1px solid #eee', backgroundColor: index % 2 === 0 ? '#fff' : '#fafafa' }}>
                              <td style={{ padding: '12px 10px', fontWeight: 'bold', fontSize: '15px' }}>{stat.monthKey}</td>
                              
                              {/* MAKE THIS CELL CLICKABLE */}
                              <td 
                                onClick={() => setExpandedMonth(expandedMonth === stat.monthKey ? null : stat.monthKey)}
                                style={{ padding: '12px 10px', textAlign: 'right', fontWeight: 'bold', color: '#1565c0', cursor: 'pointer', textDecoration: 'underline' }}
                                title="Click to view closed trades"
                              >
                                {stat.tradesClosed}
                              </td>

                              <td style={{ padding: '12px 10px', textAlign: 'right', color: parseFloat(monthWinRate) >= 50 ? '#2e7d32' : '#333', fontWeight: 'bold' }}>{monthWinRate}</td>
                              <td style={{ padding: '12px 10px', textAlign: 'right', color: '#d32f2f', fontWeight: 'bold' }}>{monthLossRate}</td>
                              <td style={{ padding: '12px 10px', textAlign: 'right', color: monthPF > 1 || monthPF === 'MAX' ? '#2e7d32' : '#d32f2f', fontWeight: 'bold' }}>{monthPF}</td>
                              <td style={{ padding: '12px 10px', textAlign: 'right', color: '#2e7d32' }}>+${stat.grossProfit.toFixed(2)}</td>
                              <td style={{ padding: '12px 10px', textAlign: 'right', color: '#d32f2f' }}>-${stat.grossLoss.toFixed(2)}</td>
                              <td style={{ padding: '12px 10px', textAlign: 'right', color: stat.realizedPL >= 0 ? '#2e7d32' : '#d32f2f', fontWeight: 'bold', fontSize: '15px' }}>{stat.realizedPL >= 0 ? '+' : '-'}${Math.abs(stat.realizedPL).toFixed(2)}</td>
                              <td style={{ padding: '12px 10px', textAlign: 'right', color: '#333', fontWeight: 'bold', fontSize: '15px' }}>
                                {eomEquityFromDB !== null ? `$${eomEquityFromDB.toFixed(2)}` : '--'}
                              </td>
                            </tr>
                            
                            {/* THE NEW EXPANDED DETAILS ROW */}
                            {expandedMonth === stat.monthKey && (
                              <tr style={{ backgroundColor: '#f0f4f8' }}>
                                <td colSpan="9" style={{ padding: '15px 20px', borderBottom: '2px solid #ccc' }}>
                                  <h4 style={{ margin: '0 0 10px 0', color: '#333' }}>Closed Trades for {stat.monthKey}</h4>
                                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', backgroundColor: '#fff', borderRadius: '4px', overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>
                                    <thead style={{ backgroundColor: '#e0e0e0' }}>
                                      <tr>
                                        {renderExpandedTH('Date', 'date', 'left')}
                                        {renderExpandedTH('Ticker', 'ticker', 'left')}
                                        {renderExpandedTH('Qty', 'qty', 'right')}
                                        {renderExpandedTH('Exit Price', 'price', 'right')}
                                        {renderExpandedTH('Net P/L ($)', 'pl', 'right')}
                                        {renderExpandedTH('Net P/L (%)', 'plPct', 'right')}
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {/* SORT THE DATA BEFORE MAPPING */}
                                      {[...stat.closedTradesList]
                                        .sort((a, b) => {
                                          let valA = a[expandedSortConfig.key];
                                          let valB = b[expandedSortConfig.key];
                                          
                                          if (valA < valB) return expandedSortConfig.direction === 'asc' ? -1 : 1;
                                          if (valA > valB) return expandedSortConfig.direction === 'asc' ? 1 : -1;
                                          return 0;
                                        })
                                        .map((ct, idx) => (
                                          <tr key={idx} style={{ borderBottom: '1px solid #eee' }}>
                                            <td style={{ padding: '8px' }}>{ct.date}</td>
                                            <td style={{ padding: '8px', fontWeight: 'bold', color: '#1565c0' }}>{ct.ticker} <span style={{fontSize:'10px', color:'#888', fontWeight:'normal'}}>#{ct.positionNum}</span></td>
                                            <td style={{ padding: '8px', textAlign: 'right' }}>{ct.qty}</td>
                                            <td style={{ padding: '8px', textAlign: 'right' }}>${ct.price.toFixed(2)}</td>
                                            <td style={{ padding: '8px', textAlign: 'right', color: ct.pl >= 0 ? '#2e7d32' : '#d32f2f', fontWeight: 'bold' }}>
                                              {ct.pl >= 0 ? '+' : ''}${ct.pl.toFixed(2)}
                                            </td>
                                            <td style={{ padding: '8px', textAlign: 'right', color: ct.plPct >= 0 ? '#2e7d32' : '#d32f2f' }}>
                                              {ct.plPct >= 0 ? '+' : ''}{(ct.plPct * 100).toFixed(2)}%
                                            </td>
                                          </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* AREA 3: BOTTOM 20% - Trade Analytics / Notes */}
          <div style={{ height: '20%', flexShrink: 0, padding: '15px 20px', overflowY: 'auto', borderTop: '1px solid #ddd', backgroundColor: '#fcfcfc', boxSizing: 'border-box' }}>
            
            {selectedTicker ? (
              <div style={{ paddingBottom: '20px' }}>
                
                {Object.values(tickerStats)
                  .filter(stat => stat.ticker === selectedTicker && stat.qty !== 0)
                  .map((stat) => {
                    const totalTickerPositions = Object.values(tickerStats).filter(s => s.ticker === stat.ticker).length;
                    const displayName = totalTickerPositions > 1 ? `${stat.ticker} (Active Trade #${stat.positionNum})` : stat.ticker;
                    const currentNoteObj = tradeNotes[stat.id] || { note: '', entryMethod: '', feedback: '' };

                    return (
                      <div key={stat.id} style={{ marginBottom: '15px', padding: '12px', backgroundColor: '#e3f2fd', borderRadius: '8px', border: '1px solid #90caf9' }}>
                        <h4 style={{ margin: '0 0 10px 0', fontSize: '14px', color: '#1565c0' }}>{displayName} [{stat.positionType}] Trade Notes</h4>
                        <div>
                          <div style={{ display: 'flex', gap: '10px', marginBottom: '8px' }}>
                            <select 
                              value={currentNoteObj.entryMethod || ''} 
                              onChange={(e) => handleNoteDataChange(stat.id, 'entryMethod', e.target.value)}
                              onBlur={() => syncTradeNoteData(stat.id)}
                              style={{ padding: '6px', borderRadius: '4px', border: '1px solid #bbdefb', outline: 'none', fontSize: '13px' }}>
                              <option value="">-- Select Entry Method --</option>
                              {entryMethods.map(m => <option key={m} value={m}>{m}</option>)}
                            </select>
                            
                            <select 
                              value={currentNoteObj.feedback || ''} 
                              onChange={(e) => handleNoteDataChange(stat.id, 'feedback', e.target.value)}
                              onBlur={() => syncTradeNoteData(stat.id)}
                              style={{ padding: '6px', borderRadius: '4px', border: '1px solid #bbdefb', outline: 'none', fontSize: '13px' }}>
                              <option value="">-- Select Feedback Tag --</option>
                              {feedbacks.map(f => <option key={f} value={f}>{f}</option>)}
                            </select>
                          </div>

                          <textarea 
                            value={currentNoteObj.note || ''} 
                            onChange={(e) => handleNoteDataChange(stat.id, 'note', e.target.value)} 
                            onBlur={() => syncTradeNoteData(stat.id)} 
                            placeholder="Add notes, thesis, or reflections for this trade cycle..." 
                            style={{ width: '100%', minHeight: '60px', padding: '8px', borderRadius: '6px', border: '1px solid #bbdefb', boxSizing: 'border-box', fontFamily: 'inherit', fontSize: '13px', resize: 'vertical' }} />
                        </div>
                      </div>
                    );
                  })
                }

                {Object.values(tickerStats)
                  .filter(stat => stat.ticker === selectedTicker && stat.qty === 0)
                  .map((stat) => {
                    const totalTickerPositions = Object.values(tickerStats).filter(s => s.ticker === stat.ticker).length;
                    const displayName = totalTickerPositions > 1 ? `${stat.ticker} (Trade #${stat.positionNum})` : stat.ticker;
                    const currentNoteObj = tradeNotes[stat.id] || { note: '', entryMethod: '', feedback: '' };

                    return (
                      <div key={stat.id} style={{ marginBottom: '15px', padding: '12px', backgroundColor: '#f8f9fa', borderRadius: '8px', border: '1px solid #e0e0e0' }}>
                        <h4 style={{ margin: '0 0 10px 0', fontSize: '14px', color: '#333' }}>{displayName} [{stat.positionType}] Closed Position Analytics</h4>
                        <div style={{ display: 'flex', gap: '15px', flexWrap: 'wrap' }}>
                          <div style={{ flex: 1, minWidth: '120px', padding: '8px', backgroundColor: '#fff', borderRadius: '6px', border: '1px solid #ddd' }}>
                            <div style={{ fontSize: '10px', color: '#666', textTransform: 'uppercase', fontWeight: 'bold' }}>Days to Hold</div>
                            <div style={{ fontSize: '16px', fontWeight: 'bold', color: '#333' }}>{stat.sharesClosed > 0 ? (stat.totalDaysHeld / stat.sharesClosed).toFixed(1) : 0} Days</div>
                          </div>
                          <div style={{ flex: 1, minWidth: '120px', padding: '8px', backgroundColor: '#fff', borderRadius: '6px', border: '1px solid #ddd' }}>
                            <div style={{ fontSize: '10px', color: '#666', textTransform: 'uppercase', fontWeight: 'bold' }}>P/L $</div>
                            <div style={{ fontSize: '16px', fontWeight: 'bold', color: stat.realizedPL >= 0 ? '#2e7d32' : '#d32f2f' }}>{stat.realizedPL >= 0 ? '+' : '-'}${Math.abs(stat.realizedPL).toFixed(2)}</div>
                          </div>
                          <div style={{ flex: 1, minWidth: '120px', padding: '8px', backgroundColor: '#fff', borderRadius: '6px', border: '1px solid #ddd' }}>
                            <div style={{ fontSize: '10px', color: '#666', textTransform: 'uppercase', fontWeight: 'bold' }}>P/L %</div>
                            <div style={{ fontSize: '16px', fontWeight: 'bold', color: stat.realizedPL >= 0 ? '#2e7d32' : '#d32f2f' }}>{stat.totalClosedCost > 0 ? (stat.realizedPL >= 0 ? '+' : '') + ((stat.realizedPL / stat.totalClosedCost) * 100).toFixed(2) + '%' : '0.00%'}</div>
                          </div>
                        </div>
                        <div style={{ marginTop: '12px' }}>
                          <div style={{ display: 'flex', gap: '10px', marginBottom: '8px' }}>
                            <select 
                              value={currentNoteObj.entryMethod || ''} 
                              onChange={(e) => handleNoteDataChange(stat.id, 'entryMethod', e.target.value)}
                              onBlur={() => syncTradeNoteData(stat.id)}
                              style={{ padding: '6px', borderRadius: '4px', border: '1px solid #ccc', outline: 'none', fontSize: '13px' }}>
                              <option value="">-- Select Entry Method --</option>
                              {entryMethods.map(m => <option key={m} value={m}>{m}</option>)}
                            </select>
                            
                            <select 
                              value={currentNoteObj.feedback || ''} 
                              onChange={(e) => handleNoteDataChange(stat.id, 'feedback', e.target.value)}
                              onBlur={() => syncTradeNoteData(stat.id)}
                              style={{ padding: '6px', borderRadius: '4px', border: '1px solid #ccc', outline: 'none', fontSize: '13px' }}>
                              <option value="">-- Select Feedback Tag --</option>
                              {feedbacks.map(f => <option key={f} value={f}>{f}</option>)}
                            </select>
                          </div>

                          <textarea 
                            value={currentNoteObj.note || ''} 
                            onChange={(e) => handleNoteDataChange(stat.id, 'note', e.target.value)} 
                            onBlur={() => syncTradeNoteData(stat.id)} 
                            placeholder="Add notes, thesis, or reflections for this trade cycle..." 
                            style={{ width: '100%', minHeight: '60px', padding: '8px', borderRadius: '6px', border: '1px solid #ccc', boxSizing: 'border-box', fontFamily: 'inherit', fontSize: '13px', resize: 'vertical' }} />
                        </div>
                      </div>
                    );
                  })
                }

              </div>
            ) : (
              <div style={{ color: '#888', display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%', fontSize: '13px' }}>
                Select a trade from the sidebar to view detailed analytics and notes.
              </div>
            )}

          </div>

        </div>
      </div>
    </div>
  );
}