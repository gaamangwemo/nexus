# NEXUS AI Learning Companion

**Track:** AI + Education

## Project description

NEXUS helps University of Botswana students learn skills outside their academic discipline by connecting what they want to learn with relevant skills offered by other students. The AI Learning Companion gives a student a focused place to describe a skill and a practical goal, then uses semantic search to recommend peer-led learning opportunities in NEXUS.

Rather than replacing teachers with an AI tutor, NEXUS uses AI to make it easier to find the right human learning partner. Students can review a recommended offer, continue into the existing exchange workflow, and learn through a real peer-to-peer session.

## Problem and target users

Students may want to develop a practical skill beyond their course of study but not know where to begin or which peers can help. Traditional listings can be difficult to search when a student's goal is phrased differently from the title of an available skill.

The target users are University of Botswana students who want to gain practical skills, especially across disciplines, and students who can teach skills they already know.

## Technical approach and use of AI

The companion collects a student's skill interest and desired outcome. The backend combines that query and each published skill offer's category, title, and description, then sends the text to an OpenAI-compatible embeddings service. It compares the resulting vectors with cosine similarity, filters for relevant offers, and ranks them using both semantic relevance and the offer's learner rating. Semantic relevance has the greater influence; ratings are adjusted using their review count so an offer with only a few reviews does not outweigh relevance, and unrated offers are not treated as zero-star offers. Recommendations show the offer's average rating and number of ratings. Embeddings are cached to avoid repeatedly processing the same text. If semantic matching is unavailable, NEXUS falls back to non-semantic recommendations and still shows any available offer ratings.

This is a focused use of AI: embeddings help recognize related meaning even when the student and teacher describe a skill differently. The current companion uses AI for peer discovery; it does not generate a learning curriculum, verify mastery, or award credits.

## Real-world impact

NEXUS can help students turn a broad interest into a concrete goal and find a peer who can help them practice. It supports interdisciplinary learning, makes student expertise easier to discover, and encourages knowledge-sharing within the campus community. Learning remains collaborative and human-led, while AI reduces the friction of finding a relevant match.

## Credits and rewards

NEXUS builds on its existing time-credit and rewards system. Students earn teaching credits by teaching through NEXUS under the platform's current exchange rules—not by using the AI companion, completing AI activities, or spending time learning. For a scheduled exchange, the instructor marks a session complete and the learner can explicitly release that session's credits from the exchange chat.

Eligible teaching credits can be redeemed through the existing NEXUS rewards catalog, which may include partner discounts, campus coffee or bookstore vouchers, and event tickets. Rewards, costs, eligibility, and availability remain subject to the platform's current rules and listings; this project does not add a separate rewards catalog or change credit policies.

## What was added to the existing project

NEXUS already provided student skill offers, peer exchanges, teaching credits, and rewards. The hackathon addition is a dedicated AI Learning Companion experience that accepts a skill and goal, uses semantic matching to surface relevant peer offers, and links students into the existing exchange flow. The accompanying session-chat release action reduces the handoff friction when a learner confirms credits for a completed session.

## Trust and limitations

AI recommendations are suggestions for discovery, not proof that a student has mastered a skill or that a peer offer guarantees a particular outcome. Students can review the offer details and decide whether to continue with a human learning partner. Credits are transferred only through the existing exchange process after the learner explicitly confirms the completed session.
