Feature: Swear words covered on stream

  Background:
    Given I am signed in to Twitch as "comedymonkey"
    And "How strict about swearing" is set to 'Everything, "damn" too'
    And I have the layout "Main", with:
      | widget          |
      | Alerts          |
      | Chat            |
      | Latest donation |
      | Event list      |

  @core @51/covers-whats-on-screen @51/covering-off @51/off-and-page-refreshed
  Scenario: Covered from the moment I switch it on, as written when I switch it off, and covered after a refresh
    Given Kettle_Kat is called "Damn_Dave" on Twitch
    When Kettle_Kat says "what the damn was that" in chat
    And Kettle_Kat donates £5.00 on Ko-fi with "that was damn brilliant"
    Then Kettle_Kat's donation alert plays with "that was damn brilliant"
    And viewers see "what the damn was that"
    And on stream, "Latest donation" says "Damn_Dave"
    And on stream, "Event list" says "Damn_Dave"
    When I turn on "Cover swear words"
    Then viewers see "that was **** brilliant"
    And viewers see "what the **** was that"
    And on stream, "Latest donation" says "A viewer"
    And on stream, "Event list" says "A viewer"
    When I turn off "Cover swear words"
    Then viewers see "what the damn was that"
    When I turn on "Cover swear words"
    And my overlay is refreshed in OBS
    Then on stream, "Event list" says "A viewer"
    And viewers don't see "Damn_Dave"

  @screen @real-overlay @chat/alert-covered-where-it-stands
  Scenario: The alert on screen carries on with the new words
    Given I am on the Chat filters page
    And Kettle_Kat's donation alert is half way through
    And viewers see "that was damn brilliant"
    When I turn on "Cover swear words"
    Then viewers see "that was **** brilliant"
    And the alert carries on from where it was

  @core @51/new-lines-covered
  Scenario Outline: A swear word is four stars, whatever the word and however it is written
    Given "Cover swear words" is on
    When Kettle_Kat says "<said>" in chat
    Then viewers see "<shown>"

    Examples:
      | said                      | shown              |
      | oh damn, a creeper        | oh ****, a creeper |
      | what a d a m n mess       | what a **** mess   |
      | crap and damn             | **** and ****      |
      | @Damn_Dave no way         | @**** no way       |
      | nether tonight            | nether tonight     |
      | oh damn Kappa nice base   | oh **** Kappa nice base |
      | /me says damn             | says ****          |

  @core @51/name-becomes-a-viewer @51/dashboard-shows-as-written
  Scenario: A name with a swear word is "A viewer" on stream and aloud, and as written on my dashboard
    Given Kettle_Kat is called "Damn_Dave" on Twitch
    And "Cover swear words" is on
    And I have the rule "New follower", with:
      | what        | is                                |
      | Starts when | Someone follows                   |
      | Step        | Read "{user} just followed" aloud |
    When Kettle_Kat follows me
    Then Kettle_Kat's follow alert plays with "A viewer"
    When Kettle_Kat's follow alert finishes
    Then viewers can hear "A viewer just followed" read aloud
    When Kettle_Kat donates £5.00 on Ko-fi with "that was damn"
    Then Kettle_Kat's donation alert plays with "A viewer"
    And Kettle_Kat's donation alert plays with "that was ****"
    And Activity says "Damn_Dave"
    And the list "Donations" has:
      | who       | message       |
      | Damn_Dave | that was damn |
    When Kettle_Kat says "that was damn" in chat
    Then viewers see "that was ****"
    And viewers don't see "Damn_Dave"
    And my chat ends with:
      | who       | says          | marked |
      | Damn_Dave | that was damn |        |

  @core @chat/voice-leaves-swear-words-out @chat/blocked-words-covered-too
  Scenario: A donation's message is covered, read without the word, and my blocked words count too
    Given "Cover swear words" is on
    And the donation alert has:
      | what                   | is |
      | Read the message aloud | on |
    And the word "spoiler*" is blocked on Twitch
    When Kettle_Kat donates £5.00 on Ko-fi with "that was damn brilliant"
    Then Kettle_Kat's donation alert plays with "that was **** brilliant"
    And Kettle_Kat's donation alert plays with "Kettle_Kat"
    And viewers can hear "that was brilliant" read aloud
    When Kettle_Kat's donation alert finishes
    And SubSam donates £5.00 on Ko-fi with "spoilers: he wins"
    Then SubSam's donation alert plays with "****: he wins"
    When I block the word "wins"
    Then viewers see "****: he ****"

  @core @51/own-messages-covered
  Scenario: ShowSteward's own replies are covered with their links whole, and what I type is not
    Given "Cover swear words" is on
    And I have the command "!clips", with:
      | what          | is                                               |
      | Reply in chat | That was damn good: https://example.com/damn-good |
    When Kettle_Kat says "!clips" in chat
    Then ShowSteward says "That was **** good: https://example.com/damn-good" in chat
    When I say "oh damn" in chat
    Then Twitch is sent:
      | what    | is           |
      | Message | oh damn      |
      | From    | comedymonkey |
