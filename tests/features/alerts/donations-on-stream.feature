Feature: What a donation, membership or order looks like on stream

  @core @43/activity-words @43/event-list-rows @43/real-kofi-tests-queued
  Scenario: Four payments at once, in Activity and on the event list
    Given Ko-fi is connected
    And I have the widget "Event list"
    When these come in on Ko-fi:
      | who        | what       | for             | amount |
      | Kettle_Kat | donation   |                 | £5.00  |
      | Rookwood   | membership | the tier "Gold" | £4.00  |
      | SubSam     | shop order | 2 things        | £12.00 |
      | VipVera    | commission |                 | £30.00 |
    Then Kettle_Kat's donation alert plays
    And 3 alerts are waiting
    And Activity has:
      | line                                                 |
      | VipVera commissioned you on Ko-fi · £30.00           |
      | SubSam bought 2 things from your Ko-fi shop · £12.00 |
      | Rookwood became a Gold member on Ko-fi · £4.00       |
      | Kettle_Kat donated £5.00 on Ko-fi                    |
    When all the alerts have played
    Then 4 alerts have played
    And 0 alerts are waiting
    And on stream, "Event list" has:
      | name       | what         |
      | VipVera    | commission   |
      | SubSam     | £12.00 order |
      | Rookwood   | new member   |
      | Kettle_Kat | £5.00        |
    When I change the widget "Event list" to have:
      | what      | is  |
      | Donations | off |
    Then on stream, "Event list" isn't showing

  @core @alerts/words-when-something-is-missing
  Scenario: When Ko-fi leaves something out
    Given Ko-fi is connected
    When these come in on Ko-fi:
      | who        | what       | for     | amount |
      | Kettle_Kat | membership | no tier | £4.00  |
    Then viewers see "Member"
    When all the alerts have played
    And these come in on Ko-fi:
      | who        | what       | for     | amount |
      | Kettle_Kat | shop order | 1 thing | £12.00 |
    Then viewers see "Kettle_Kat bought something"

  @screen @real-overlay @43/long-names-inside-card
  Scenario Outline: A very long name and a very long tier fit the card
    Given the theme "<theme>" is on stream
    When these come in on Ko-fi:
      | who                  | what       | for                  | amount |
      | a name of 80 letters | membership | a tier of 80 letters | £4.00  |
    Then the name and the tier end in "…"
    And viewers see "became a member"
    And nothing reaches out of the card
    And all the words are easy to read

    Examples:
      | theme   |
      | Marquee |
      | Clean   |
      | Neon    |
      | Cosy    |

  @core @real-overlay @alerts/cosy-first-line-stands-out
  Scenario: The pink of a Cosy alert's first line can be read on its cream card
    Given the theme "Cosy" is on stream
    When Kettle_Kat follows me
    Then viewers see "New follower"
    And "New follower" stands out from Cosy's cream card by 3 to 1, and hardly more

  @screen @43/rule-triggers
  Scenario: What a rule about payments can start with
    Given I am on the Automation page
    When I press "New rule" on "No rules yet"
    And I press "Add a trigger"
    Then I can press:
      | button                               |
      | A donation arrives                   |
      | Someone joins or renews a membership |
      | Someone buys from your shop          |
      | Someone commissions you              |
    When I choose "A donation arrives"
    Then I can choose these for "From":
      | choice          |
      | Any service     |
      | Ko-fi           |
      | Tiltify         |
      | DonorDrive      |
      | Twitch charity  |
      | StreamElements  |
      | Streamlabs      |
      | Fourthwall      |
      | Buy Me a Coffee |

  @core @alerts/rule-for-one-service
  Scenario: A rule for one service leaves the others alone
    Given I have the rule "Tiltify thanks", with:
      | what                | is                 |
      | When it runs        | A donation arrives |
      | From                | Tiltify            |
      | Send a chat message | Thank you!         |
    And Ko-fi is connected
    And Tiltify is connected
    When Kettle_Kat donates £5.00 on Ko-fi
    Then nothing is said in chat
    When Kettle_Kat donates £5.00 on Tiltify
    Then ShowSteward says "Thank you!" in chat

  @screen @alerts/kofi-not-shown-in-list
  Scenario: The Ko-fi page says why a donation didn't show
    Given Ko-fi is connected
    And these alerts didn't play:
      | who        | alert          | because                    |
      | Kettle_Kat | £5.00 donation | no overlay was open in OBS |
    When I open the Ko-fi page
    Then "Kettle_Kat donated £5.00" says "Listed only"
    And "Kettle_Kat donated £5.00" says "no overlay page was open in OBS"
    And I can press "Replay"

  @by-hand @alerts/kofi-tests-from-kofi-itself
  Scenario: Tests sent from my real Ko-fi page
    Given Ko-fi is connected
    And my overlay is open in OBS
    When I send 3 tests quickly from Ko-fi's own page
    Then each one's alert plays in OBS, one after another
    And each joins the event list as its alert starts
