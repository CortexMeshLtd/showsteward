Feature: The Chat filters page

  @screen @49/page-and-place
  Scenario: On a new copy every filter is off, and the page goes from the big switch to the small ones
    Given I have just installed ShowSteward
    When I open the Studio
    Then "Chat filters" is the first page under "Safety"
    When I open the Chat filters page
    Then the page says "Twitch is not connected"
    And I can press "Connect Twitch"
    And the page has, in this order:
      | heading                       |
      | Family friendly               |
      | Filters                       |
      | When a filter catches someone |
      | Who is left alone             |
      | On stream                     |
      | Kept on Twitch                |
      | Try a message                 |
      | This stream                   |
    And my settings are:
      | setting           | is  |
      | Family friendly   | off |
      | Swearing          | off |
      | Links             | off |
      | Capitals          | off |
      | Emote spam        | off |
      | Cover swear words | off |
      | VIPs              | off |
      | Subscribers       | off |

  @screen @chat/page-asks-for-permission
  Scenario: The page asks for permission to delete once a filter needs it
    Given I am signed in to Twitch
    And Twitch has not let ShowSteward "Moderation"
    When I open the Chat filters page
    Then the page says "Emote spam"
    And the page doesn't say "ShowSteward can't delete messages yet"
    When I turn on "Links"
    Then the page says "ShowSteward can't delete messages yet"
    And I can press "Allow on Twitch"

  @core @49/saved-as-changed @chat/line-hidden-for-good
  Scenario: What I choose about chat is kept
    Given my settings are:
      | setting                     | is                                     |
      | Links                       | on                                     |
      | The second time             | Delete it, and a 10 minute time-out    |
      | Say why in chat             | Never                                  |
      | VIPs                        | on                                     |
      | Cover swear words           | on                                     |
      | The line under the chat box | off                                    |
    When ShowSteward restarts
    Then my settings are:
      | setting                     | is                                     |
      | Links                       | on                                     |
      | The second time             | Delete it, and a 10 minute time-out    |
      | Say why in chat             | Never                                  |
      | VIPs                        | on                                     |
      | Cover swear words           | on                                     |
      | The line under the chat box | off                                    |

  @core @chat/try-names-the-filter
  Scenario Outline: Trying a message names the right filter and why, and does nothing in chat
    Given I am signed in to Twitch
    And "How strict about swearing" is set to 'Everything, "damn" too'
    And "Links" is <switched>
    And "Swearing" is <switched>
    When I type "<message>" in "Try a message"
    Then the answer is "<answer>", because of "<part>"
    And nothing is said in chat
    And 0 messages have been caught this stream

    Examples:
      | switched | message             | answer                       | part            |
      | on       | see www.example.com | Links                        | www.example.com |
      | off      | see www.example.com | Links, which is switched off | www.example.com |
      | on       | oh damn             | Swearing                     | ****            |
      | on       | nice base today     | No filter                    |                 |

  @screen @49/try-a-message
  Scenario: Trying messages before I trust the filters
    Given "How strict about swearing" is set to 'Everything, "damn" too'
    And "Links" is on
    And "Swearing" is on
    And I am on the Chat filters page
    When I type "see www.example.com" in "Try a message"
    Then the page says "Links catches this"
    And the page says "because of www.example.com"
    And the page says "Nothing is sent to your chat."
    When I type "oh damn" in "Try a message"
    Then the page says "Swearing catches this"
    And the page says "because of ****"
    When I type "nice base today" in "Try a message"
    Then the page says "No filter catches this"
    When I turn off "Links"
    And I type "see www.example.com" in "Try a message"
    Then the page says "Links would catch this"
    And the page says "because of www.example.com"
    And the page says "That filter is switched off."

  @screen @49/undo-time-out @chat/this-stream-newest-three
  Scenario: This stream counts what was caught, and can end a time-out
    When I open the Chat filters page
    Then the page says "Nothing caught so far."
    When 14 messages are caught this stream, the newest being:
      | time  | who        | for      | done                         |
      | 20:52 | Kettle_Kat | a link   | timed out for 10 minutes     |
      | 20:50 | Rookwood   | capitals | deleted                      |
      | 20:47 | SubSam     | a link   | deleted                      |
      | 20:44 | VipVera    | a link   | deleted                      |
    Then the page says "14 caught so far."
    And the list "This stream" has:
      | who        | line                                 |
      | Kettle_Kat | 20:52 · a link · 10 minute time-out  |
      | Rookwood   | 20:50 · capitals · deleted           |
      | SubSam     | 20:47 · a link · deleted             |
    When I press "Undo time-out" on Kettle_Kat's line
    Then ShowSteward is asked to "Undo time-out", with:
      | what | is         |
      | Who  | Kettle_Kat |
    And the page has no "Undo time-out"
    And the keyboard is on "Caught this stream"

  @screen @chat/automod-level-refused
  Scenario: A new AutoMod level that Twitch doesn't take goes back
    Given I am signed in to Twitch
    And AutoMod is at "level 3" on Twitch
    And I am on the Chat filters page
    And Twitch can't be reached
    When I set "AutoMod level" to "Level 1: a little"
    Then I am told "AutoMod was not changed"
    And "AutoMod level" is set to "Level 3: more"

  @screen @chat/filter-change-not-saved
  Scenario: A change that can't be saved is kept, and says so
    Given I am signed in to Twitch
    And I am on the Chat filters page
    And ShowSteward can't write its settings
    When I turn on "Links"
    Then I am told "Not saved: ShowSteward couldn't write to your disk"
    And I am told "It is kept until you close ShowSteward."
    And "Links" is on
    When Rookwood says "buy followers at www.example.com" in chat
    Then Rookwood's message is deleted

  @screen @49/background-service-away
  Scenario: What I typed waits for the background service, and is saved once it is back
    When I open the Links page
    And I type "{user}, no links please!" in "What ShowSteward says"
    And ShowSteward doesn't answer the page
    Then I can't press "Catch links written to get round this"
    And "What ShowSteward says" has the words "{user}, no links please!"
    When ShowSteward answers the page again
    And I press the key "Tab"
    Then ShowSteward is asked to "Save the chat filters", with:
      | what                  | is                       |
      | What ShowSteward says | {user}, no links please! |

  @screen @49/links-filter-settings
  Scenario: The Links page, and sites it won't take
    Given "Sites anyone can link to" has "example.com"
    And I am on the Chat filters page
    When I press "Change" on "Links"
    Then the Links page opens
    And the page has, in this order:
      | heading                                 |
      | Sites anyone can link to                |
      | !permit name                            |
      | How long they have                      |
      | Catch links written to get round this   |
      | What ShowSteward says                   |
    When I add "https://example.com/" to "Sites anyone can link to"
    Then I am told "That site is on the list already."
    When I add "imgur" to "Sites anyone can link to"
    Then I am told '"imgur" is not a site. Type it like example.com, or paste a link to it.'
    And nothing is saved

  @screen @49/own-permit-and-other-filters
  Scenario: Two !permit commands: I say which to keep
    Given "Links" is on
    And I have the command "!permit"
    When I open the Links page
    Then the page says "Your command !permit and the built-in !permit share a name. Which one should answer to !permit? Until you choose, yours does."
    When I press "Keep the built-in"
    Then the page doesn't say "Which one should answer to !permit?"

  @screen @chat/swearing-page
  Scenario: The Swearing page, with its words covered until I ask
    When I open the Swearing page
    Then I can choose these for "How strict":
      | choice                 |
      | Strong words           |
      | Strong and everyday    |
      | Everything, "damn" too |
    And the page has no "Hide the words"
    When I press "Show the words"
    Then the page lists the words of "Strong and everyday"
    And I can press "Hide the words"
    When I go to another page and come back
    Then I can press "Show the words"
    When I add "damn" to "Never catch"
    Then "Never catch" has "damn"
    When I add "damn" to "Never catch"
    Then I am told "That word is on the list already."

  @screen @chat/capitals-choices
  Scenario: What I can choose for capitals
    When I open the Capitals page
    Then I can choose these for "How much of the message":
      | choice        |
      | More than 50% |
      | More than 70% |
      | More than 90% |
      | All of it     |
    And I can choose these for "Leave short messages alone":
      | choice                  |
      | Shorter than 12 letters |
      | Shorter than 20 letters |
      | Shorter than 30 letters |

  @screen @chat/most-emotes
  Scenario: The most emotes, with the buttons and by typing
    Given "Most emotes in one message" is set to "8"
    When I open the Emote spam page
    And I press "More"
    Then "Most emotes in one message" is set to "9"
    When I press "Fewer"
    Then "Most emotes in one message" is set to "8"
    When I type "50" in "Most emotes in one message"
    And I press the key "Enter"
    Then "Most emotes in one message" is set to "50"
    When I type "51" in "Most emotes in one message"
    And I press the key "Enter"
    Then "Most emotes in one message" has the words "51"
    And the page says "Give a whole number from 1 to 50."
    When I type "0" in "Most emotes in one message"
    And I press the key "Enter"
    Then "Most emotes in one message" has the words "0"
    And the page says "Give a whole number from 1 to 50."
    And nothing is saved
