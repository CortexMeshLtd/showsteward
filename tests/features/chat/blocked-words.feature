Feature: Words blocked on Twitch

  @core @49/blocked-words-list @49/add-and-remove-blocked-words
  Scenario: Blocking a word, taking it off and blocking it again
    Given I am signed in to Twitch
    And these words are blocked on Twitch:
      | word       | added by |
      | spoiler    | me       |
      | the ending | ModMina  |
    When I block the word "creeper"
    Then these words are blocked on Twitch:
      | word       | added by |
      | spoiler    | me       |
      | the ending | ModMina  |
      | creeper    | me       |
    When I unblock the word "creeper"
    Then the word "creeper" isn't blocked on Twitch
    And the word "spoiler" is blocked on Twitch
    When I block the word "creeper"
    Then the word "creeper" is blocked on Twitch

  @core @chat/word-not-blocked
  Scenario Outline: A word that can't be blocked says why
    Given I am signed in to Twitch
    And these words are blocked on Twitch:
      | word    | added by |
      | spoiler | me       |
    When I block the word "<typed>"
    Then I am told "<told>"
    And these words are blocked on Twitch:
      | word    | added by |
      | spoiler | me       |

    Examples:
      | typed   | told                                                            |
      | spoiler | That is on the list already.                                    |
      | a       | Type at least two letters: Twitch does not block shorter words. |
      | a*      | Type at least two letters: Twitch does not block shorter words. |
      | sp*iler | Put * at the start or the end of the word, not in the middle.   |

  @screen @chat/blocked-words-shown
  Scenario: Reading my list, with the swear words covered
    Given these words are blocked on Twitch:
      | word                             | added by                   |
      | spoiler                          | me on 3 January            |
      | the ending                       | ModMina on 3 January       |
      | [a swear word: c and 5 letters]  | AutoMod, until 21:40 today |
    When I open the Blocked words page
    Then the list has:
      | Word       | Added by                        |
      | c•••••     | From AutoMod, until 21:40 today |
      | spoiler    | Added by you, 3 January         |
      | the ending | Added by ModMina, 3 January     |
    When I press "Show the words"
    Then the page doesn't say "c•••••"
    When I go to another page and come back
    Then the page says "c•••••"
    When I type "END" in "Find a word"
    Then the list has:
      | Word       |
      | the ending |
    When I type "zzz" in "Find a word"
    Then the page says "No blocked word has that in it."

  @screen @chat/family-friendly-words-are-one-line
  Scenario: Family friendly's words are one line, until I open it
    Given these words are blocked on Twitch:
      | word                   | added by        |
      | spoiler                | me              |
      | the ending             | me              |
      | [34 swear words]       | Family friendly |
    When I open the Blocked words page
    Then the list has:
      | Word                    |
      | spoiler                 |
      | the ending              |
      | 34 from family friendly |
    And the page says "36 words: 2 added by you or a mod, 34 from family friendly"
    When I press "Show" on "34 from family friendly"
    Then the list "Blocked words" has 37 rows
    And 34 of them are a first letter and dots

  @screen @chat/blocked-words-in-columns
  Scenario: A long list fills the room there is, with its tools in reach
    Given 400 words are blocked on Twitch
    And the Studio is 1920 by 1080
    When I open the Blocked words page
    Then the words are in 4 columns
    When I scroll to the end of the page
    Then "Find a word" is in view
    And "Show the words" is in view
    And "400 words" is in view
    When the Studio is on a portrait monitor
    Then the words are in 2 columns

  @screen @chat/undo-blocks-the-word-again
  Scenario: Blocking my first word on the page, and changing my mind twice
    Given 0 words are blocked on Twitch
    When I open the Blocked words page
    Then the page says "No words are blocked yet."
    When I type "spoiler" in "A word or phrase"
    And I press "Block it"
    Then I am told "Blocked on Twitch"
    And "A word or phrase" is empty
    When I type "spoiler" in "A word or phrase"
    And I press "Block it"
    Then the page says "That is on the list already."
    And "A word or phrase" has the words "spoiler"
    When I press "Remove" on "spoiler"
    Then I am told '"spoiler" is no longer blocked'
    When I press "Undo"
    Then ShowSteward is asked to "Block a word", with:
      | what | is      |
      | Word | spoiler |
    And I am told "Blocked again"

  @screen @chat/covered-word-removed-unseen
  Scenario: Removing a covered word never shows it
    Given these words are blocked on Twitch:
      | word                            | added by |
      | [a swear word: c and 5 letters] | me       |
    When I open the Blocked words page
    And I press "Remove" on "c•••••"
    Then I am told "That word is no longer blocked"
    And the word itself was never on the page

  @screen @49/blocked-words-unreadable
  Scenario: Without permission to change the list, I can still read it
    Given Twitch has not let ShowSteward "Blocked words and AutoMod"
    And the word "spoiler" is blocked on Twitch
    When I open the Blocked words page
    Then the page says "ShowSteward can read this list but not change it yet"
    And I can press "Allow on Twitch"
    And the page has no "A word or phrase"
    And "spoiler" is in the list

  @screen @chat/blocked-words-not-allowed
  Scenario: Without permission to read the list, the page asks for it
    Given Twitch has not let ShowSteward "Read my blocked words"
    When I open the Blocked words page
    Then the page says "ShowSteward can't see your blocked words yet"
    And I can press "Allow on Twitch"
    And the page doesn't say "No words are blocked yet."

  @screen @chat/blocked-words-offline
  Scenario: Without the internet, the page never says that nothing is blocked
    Given I closed ShowSteward
    And Twitch can't be reached
    When I start ShowSteward
    And I open the Blocked words page
    Then the page says "Your blocked words can't be shown"
    And I can press "Try again"
    And the page doesn't say "No words are blocked yet."
