import { useNavigate } from 'react-router-dom';

export default function Landing() {
  const navigate = useNavigate();

  const engineGroups: Array<{ title: string; items: string[] }> = [
    {
      title: 'Staff Surveillance',
      items: [
        'Price Integrity Scanner',
        'Behavioral Baseline Monitor',
        'Velocity Anomaly Detector',
        'Product Focus Anomaly',
        'Refund Integrity Scanner',
        'Shift Anomaly Detector',
      ],
    },
    {
      title: 'Inventory Reality',
      items: [
        'Stock Reality Reconciler',
        'Phantom Inventory Detector',
        'Delivery Discrepancy Detector',
        'Dead Product Detector',
      ],
    },
    {
      title: 'Financial Integrity',
      items: [
        'Profit Reality Calculator',
        'Margin Erosion Tracker',
        'Split Transaction Detector',
        'Revenue Integrity Validator',
        'Expense Anomaly Detector',
      ],
    },
    {
      title: 'Operational Intelligence',
      items: [
        'Ghost Transaction Detector',
        'Weekly Pattern Analyser',
        'Correlation Engine',
        'Opportunity Detector',
      ],
    },
  ];

  return (
    <div className="min-h-screen bg-gray-950 text-white">
      <section className="flex flex-col items-center justify-center text-center px-4 py-16 md:py-24 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-blue-900/20 via-gray-950 to-purple-900/20 animate-pulse"></div>
        <div className="relative z-10">
          <div className="flex items-center justify-center gap-3 mb-8">
            <div className="w-14 h-14 bg-gradient-to-br from-blue-500 to-blue-700 rounded-2xl flex items-center justify-center shadow-lg shadow-blue-900/50">
              <span className="text-white font-black text-2xl">IQ</span>
            </div>
            <span className="text-4xl font-black text-white">OpsIQ</span>
          </div>

          <h1 className="text-4xl font-black text-white mb-4 md:mb-6 leading-tight max-w-4xl">
            The AI Control Room Your Business Deserves
          </h1>
          <p className="text-base md:text-xl text-gray-400 max-w-2xl mx-auto mb-8 px-4">
            While you focus on growth, OpsIQ watches every transaction, monitors every staff action, detects every anomaly — and tells you exactly what to do next.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center mb-6 w-full max-w-md sm:max-w-none px-4">
            <button
              type="button"
              onClick={() => navigate('/owner/login')}
              className="w-full sm:w-auto px-8 py-4 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-2xl text-lg transition-all shadow-xl shadow-blue-900/40"
            >
              Owner Login
            </button>
            <button
              type="button"
              onClick={() => navigate('/staff')}
              className="w-full sm:w-auto px-8 py-4 bg-gray-700 hover:bg-gray-600 text-white font-bold rounded-2xl text-lg transition-all"
            >
              Staff Login
            </button>
          </div>

          <div className="flex gap-4 justify-center flex-wrap mt-6 px-4">
            <span className="bg-blue-900/50 border border-blue-700 text-blue-300 px-4 py-2 rounded-full text-sm">
              🔍 20 Detection Engines
            </span>
            <span className="bg-green-900/50 border border-green-700 text-green-300 px-4 py-2 rounded-full text-sm">
              ⚡ Real-time Alerts
            </span>
            <span className="bg-purple-900/50 border border-purple-700 text-purple-300 px-4 py-2 rounded-full text-sm">
              🤖 AI Analysis
            </span>
          </div>
        </div>
      </section>

      <section className="px-4 pb-16">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto px-4 mb-16">
          <div className="bg-gray-800 border border-gray-700 rounded-2xl p-6 md:p-8 text-center">
            <div className="text-lg md:text-xl font-bold text-white mb-2">
              TRUST
            </div>
            <div className="text-base text-gray-400">
              Know if your data is real or manipulated.
            </div>
          </div>
          <div className="bg-gray-800 border border-gray-700 rounded-2xl p-6 md:p-8 text-center">
            <div className="text-lg md:text-xl font-bold text-white mb-2">
              INTELLIGENCE
            </div>
            <div className="text-base text-gray-400">
              See what is happening before it becomes a loss.
            </div>
          </div>
          <div className="bg-gray-800 border border-gray-700 rounded-2xl p-6 md:p-8 text-center">
            <div className="text-lg md:text-xl font-bold text-white mb-2">
              OPPORTUNITY
            </div>
            <div className="text-base text-gray-400">
              Know exactly where your next profit is hiding.
            </div>
          </div>
        </div>
      </section>

      <section className="bg-gray-900 py-12 md:py-20 px-4">
        <h2 className="text-2xl md:text-3xl font-bold text-white text-center mb-8 md:mb-12 px-4">
          What OpsIQ Watches For You
        </h2>

        <div className="mx-auto grid max-w-6xl grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 px-4">
          {engineGroups.map((group) => (
            <div key={group.title} className="space-y-3 min-w-0">
              <div className="text-base font-bold text-white text-center">
                {group.title}
              </div>
              {group.items.map((engine) => (
                <div
                  key={engine}
                  className="bg-gray-800 rounded-xl p-4 border border-gray-700 text-sm md:text-base"
                >
                  {engine}
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
