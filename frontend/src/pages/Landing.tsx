import { Link } from 'react-router-dom';

export const Landing: React.FC = () => {
  return (
    <div className="min-h-screen bg-white">
      {/* Navigation Header */}
      <header className="px-8 py-4 flex items-center justify-between" style={{ background: '#1e7a46' }}>
        <div className="flex items-center gap-4">
          <img 
            src="/images/node.png"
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
      <main className="mx-auto grid w-full max-w-7xl grid-cols-1 items-center gap-8 bg-white px-6 py-10 lg:grid-cols-2 lg:gap-12 lg:px-10">
        {/* Left Content */}
        <div className="w-full max-w-[520px] justify-self-center">
          <div
            className="aspect-[5/4] w-full overflow-hidden transition-transform duration-300 hover:-translate-y-1 hover:scale-[1.02]"
            style={{
              borderRadius: '96px',
              boxShadow: '0 16px 42px rgba(0, 0, 0, 0.22)'
            }}
          >
            <img
              src="/images/registration-hero.jpg"
              alt="Students learning together"
              className="h-full w-full object-cover"
            />
          </div>
        </div>

        {/* Right Content */}
        <div className="w-full max-w-xl justify-self-center lg:justify-self-start">
          <h1 className="mb-6 text-3xl font-bold leading-tight text-gray-900">
            The premier platform for skill exchange and peer learning
          </h1>

          <ul className="mb-6 list-disc space-y-2 pl-5 text-base leading-relaxed text-gray-700">
            <li>Empowering students to become multifaceted by learning new skills outside their discipline.</li>
            <li>Connecting tertiary students nationwide.</li>
            <li>Get rewarded for sharing your skills with others.</li>
          </ul>

          <div className="flex items-center">
            <Link
              to="/register"
              className="mt-1 rounded-full px-9 py-3 text-base font-semibold transition-all duration-300 hover:-translate-y-1 hover:scale-105"
              style={{
                background: '#1e7a46',
                color: 'white',
                boxShadow: '0 8px 24px rgba(30, 122, 70, 0.25)'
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
