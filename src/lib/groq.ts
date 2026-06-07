const GROQ_API_KEY = import.meta.env.VITE_GROQ_API_KEY || '';

export async function categorizeProduct(productName: string): Promise<string> {
  if (!GROQ_API_KEY) {
    console.warn('Groq API key not found, using default category');
    return 'General';
  }

  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${GROQ_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'llama3-8b-8192',
        messages: [
          {
            role: 'system',
            content: 'You are a product categorization assistant. Given a product name, return only the category name. Use common retail categories like: Food, Beverage, Pharmacy/Medicine, Stationery, Electronics, Clothing, Toiletries, Cleaning, General. If the product clearly belongs to a different category, use that category name. Return only the category name, nothing else.'
          },
          {
            role: 'user',
            content: `Categorize this product: ${productName}`
          }
        ],
        temperature: 0.3,
        max_tokens: 50,
      }),
    });

    const data = await response.json();
    const category = data.choices?.[0]?.message?.content?.trim() || 'General';
    return category;
  } catch (error) {
    console.error('Groq API error:', error);
    return 'General';
  }
}

export async function categorizeExpense(description: string): Promise<string> {
  if (!GROQ_API_KEY) {
    console.warn('Groq API key not found, using default category');
    return 'Other';
  }

  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${GROQ_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'llama3-8b-8192',
        messages: [
          {
            role: 'system',
            content: 'You are an expense categorization assistant. Given an expense description, return only the category name. Use these categories: Rent, Electricity, Salary, Supplier Payment, Transport, Equipment, Repairs, Other. If the description clearly matches a different category, use that category name. Return only the category name, nothing else.'
          },
          {
            role: 'user',
            content: `Categorize this expense: ${description}`
          }
        ],
        temperature: 0.3,
        max_tokens: 50,
      }),
    });

    const data = await response.json();
    const category = data.choices?.[0]?.message?.content?.trim() || 'Other';
    return category;
  } catch (error) {
    console.error('Groq API error:', error);
    return 'Other';
  }
}
