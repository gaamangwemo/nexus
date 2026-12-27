import { Link } from 'react-router-dom';

export const Landing: React.FC = () => {
  return (
    <div className="min-h-screen bg-white">
      {/* Navigation Header */}
      <header className="px-8 py-4 flex items-center justify-between" style={{ background: '#1e7a46' }}>
        <div className="flex items-center gap-4">
          <img 
            src="/images/Node.png" 
            alt="NEXUS Logo" 
            className="w-14 h-14 object-contain"
          />
          <span className="text-white text-3xl font-bold tracking-wide">NEXUS</span>
        </div>

        <nav className="flex items-center gap-8">
          <Link to="/" className="text-white hover:opacity-80 transition-opacity">
            Home
          </Link>
          <Link to="/about" className="text-white hover:opacity-80 transition-opacity">
            About Us
          </Link>
          <Link
            to="/login"
            className="px-6 py-2 border-2 border-white text-white rounded hover:bg-white transition-all duration-300 hover:-translate-y-1 hover:scale-105"
            style={{ 
              boxShadow: '0 8px 20px rgba(0, 0, 0, 0.15)'
            }}
            onMouseEnter={(e) => e.currentTarget.style.color = '#1e7a46'}
            onMouseLeave={(e) => e.currentTarget.style.color = 'white'}
          >
            Login
          </Link>
        </nav>
      </header>

      {/* Hero Section */}
      <main className="px-14 pt-12 pb-6 flex items-center gap-0 bg-white">
        {/* Left Content */}
        <div className="flex-1 relative flex items-center justify-center">
          <div className="relative">
            <div 
              className="w-[700px] max-w-full aspect-[5/4] overflow-hidden transition-all duration-300 hover:-translate-y-2 hover:scale-105"
              style={{ 
                borderRadius: '140px',
                boxShadow: '0 20px 60px rgba(0, 0, 0, 0.3)'
              }}
            >
              <img 
                src="/images/registration-hero.jpg" 
                alt="Students learning together" 
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>

        {/* Right Content */}
        <div className="flex-1 max-w-xl -translate-x-8 -translate-y-8">
          <h1 className="text-gray-900 text-4xl font-bold leading-tight mb-8">
            The premier platform for skill exchange and peer learning
          </h1>

          <ul className="text-gray-700 text-lg mb-8 leading-relaxed list-disc pl-6">
            <li className="mb-3">Empowering students to become multifaceted by learning new skills outside their discipline.</li>
            <li className="mb-3">Connecting tertiary students nationwide.</li>
            <li>Get rewarded for sharing your skills with others.</li>
          </ul>

          <div className="flex items-center gap-6">
            <Link
              to="/register"
              className="ml-24 mt-2 px-12 py-4 text-lg font-semibold rounded-full transition-all duration-300 hover:-translate-y-1 hover:scale-105"
              style={{ 
                background: '#1e7a46',
                color: 'white',
                boxShadow: '0 10px 30px rgba(30, 122, 70, 0.3)'
              }}
            >
              REGISTER NOW
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
};
