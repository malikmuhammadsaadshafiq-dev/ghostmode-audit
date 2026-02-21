'use client'

import { useState } from 'react'
import { Check, X, Menu, X as CloseIcon, ChevronDown } from 'lucide-react'
import Link from 'next/link'

interface PricingTier {
  name: string
  price: number
  interval: string
  description: string
  features: string[]
  cta: string
  highlighted?: boolean
}

interface FAQItem {
  question: string
  answer: string
}

const pricingTiers: PricingTier[] = [
  {
    name: 'Free',
    price: 0,
    interval: 'month',
    description: 'Perfect for testing the waters with your first audit',
    features: [
      '1 simulation per month',
      'Email silence detector',
      'Basic dependency mapper',
      'Continuity score calculator',
      'Email reports',
      '7-day data retention'
    ],
    cta: 'Start Free'
  },
  {
    name: 'Pro',
    price: 12,
    interval: 'month',
    description: 'For growing businesses ready to automate',
    features: [
      'Unlimited simulations',
      'Critical path analyzer',
      'Automation gap identifier',
      'Ghost mode scheduler',
      'Slack & Teams notifications',
      '5 team members',
      'PDF report generation',
      '90-day data retention'
    ],
    cta: 'Start Pro Trial',
    highlighted: true
  },
  {
    name: 'Business',
    price: 49,
    interval: 'month',
    description: 'Advanced continuity planning for scaling teams',
    features: [
      'Everything in Pro',
      'Escalation simulation engine',
      'Custom API integrations',
      'Unlimited team members',
      'White-label reports',
      'Priority support',
      'Unlimited data retention',
      'Dedicated account manager'
    ],
    cta: 'Contact Sales'
  }
]

const faqs: FAQItem[] = [
  {
    question: 'How does the 5-day simulation work?',
    answer: 'GhostMode Audit creates a controlled environment where we monitor your business communications and workflows while you maintain normal operations. We track response times, system dependencies, and process bottlenecks to identify exactly what breaks when you are unavailable.'
  },
  {
    question: 'Is my data secure during the audit?',
    answer: 'Absolutely. We use OAuth 2.0 for secure API access to Gmail and Outlook, encrypt all data at rest and in transit, and automatically purge simulation data after your retention period expires. We are SOC 2 Type II compliant.'
  },
  {
    question: 'Can I cancel my subscription anytime?',
    answer: 'Yes, you can cancel your Pro or Business subscription at any time. You will retain access until the end of your billing period. Free accounts remain active indefinitely with monthly usage limits.'
  },
  {
    question: 'What happens if I exceed my simulation limits?',
    answer: 'Free tier users can purchase individual simulation credits. Pro users have unlimited simulations. We will notify you before hitting any limits and never interrupt an active simulation.'
  },
  {
    question: 'Do you offer refunds?',
    answer: 'We offer a 14-day money-back guarantee for Pro and Business plans. If GhostMode Audit does not identify critical continuity gaps in your business, contact us for a full refund.'
  }
]

function Navigation() {
  const [isOpen, setIsOpen] = useState(false)

  return (
    <nav className="bg-[#0F172A] text-white sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between items-center h-16">
          <div className="flex items-center">
            <Link href="/" className="text-xl font-bold tracking-tight">
              GhostMode Audit
            </Link>
          </div>
          
          <div className="hidden md:flex items-center space-x-8">
            <Link href="/features" className="text-slate-300 hover:text-white transition-colors">Features</Link>
            <Link href="/pricing" className="text-white font-medium">Pricing</Link>
            <Link href="/about" className="text-slate-300 hover:text-white transition-colors">About</Link>
            <Link href="/login" className="text-slate-300 hover:text-white transition-colors">Login</Link>
            <Link 
              href="/signup" 
              className="bg-white text-[#0F172A] px-4 py-2 rounded-lg font-medium hover:bg-slate-100 transition-colors"
            >
              Get Started
            </Link>
          </div>

          <div className="md:hidden">
            <button 
              onClick={() => setIsOpen(!isOpen)}
              className="p-2 rounded-md text-slate-300 hover:text-white hover:bg-slate-800"
            >
              {isOpen ? <CloseIcon className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>
        </div>
      </div>

      {isOpen && (
        <div className="md:hidden bg-[#0F172A] border-t border-slate-800">
          <div className="px-2 pt-2 pb-3 space-y-1 sm:px-3