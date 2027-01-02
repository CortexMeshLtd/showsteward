Feature: A web page and an answer in chat list the sounds viewers can play

  Background:
    Given I am signed in to Twitch as "KettleOne"
    And I am live
    And I have these sounds:
      | name      | price      | switched | wait       | played by  |
      | #bonk     | Free       | On       | 30 seconds | Kettle_Kat |
      | #airhorn  | Free       | On       | 45 seconds | Nobody     |
      | #goat     | 50 Coins   | On       | 30 seconds | Nobody     |
      | #boo      | Free       | Off      | 30 seconds | Nobody     |
      | #drumroll | Its reward | On       | 30 seconds | Nobody     |

  @core @sounds/list-page-switched-on
  Scenario: The page has only the free sounds, and follows what I change
    When I turn on "A page listing your sounds"
    Then the list page has:
      | sound    | wait       |
      | #airhorn | 45 seconds |
      | #bonk    | 30 seconds |
    And the list page doesn't say "Kettle_Kat"
    And the list page doesn't say "live"
    When I turn off the sound "#bonk"
    And 2 seconds pass
    Then the list page has:
      | sound    | wait       |
      | #airhorn | 45 seconds |
    When the sound "#airhorn" costs 50 Coins
    And 2 seconds pass
    Then the list page says "No sounds to play from chat yet"
    When I turn off "Sounds on"
    And 2 seconds pass
    Then the list page says "Sounds are off for now"
    When I turn off "A page listing your sounds"
    Then the list page says "This list isn't available right now"

  @core @sounds/list-page-says-when
  Scenario: The page is recognisably mine, and says how old it is
    When I turn on "A page listing your sounds"
    Then the list page says "KettleOne's sounds"
    And the list page has my picture from Twitch
    And the list page says "2 sounds anyone in chat can play · Changed just now"
    When 5 minutes pass
    Then the list page says "Changed 5 minutes ago"

  @core @sounds/long-list-has-letters
  Scenario: A long list has a heading for each letter
    Given I have 40 free sounds
    When I turn on "A page listing your sounds"
    Then the list page's search box says "Find one of 42 sounds"
    And the list page has these sounds under "A":
      | sound       |
      | #a-sound-1  |
      | #a-sound-27 |
      | #airhorn    |

  @core @sounds/list-page-restored @sounds/list-page-another-account
  Scenario: The page follows a backup I put back, and moves with me to another channel
    Given "A page listing your sounds" is on
    When my stream ends
    And I put back a backup with only the sound "#creeper"
    And 2 seconds pass
    Then the list page has:
      | sound    | wait       |
      | #creeper | 30 seconds |
    When I sign in to Twitch as "KettleTwo"
    Then the list page of "KettleOne" says "This list isn't available right now"
    And the list page of "KettleTwo" has:
      | sound    | wait       |
      | #creeper | 30 seconds |

  @core @sounds/list-page-kept-a-day @sounds/list-page-90-days
  Scenario: Somebody who had the page open sees the old list for up to a day, and a page left alone goes after 90
    Given "A page listing your sounds" is on
    And Rookwood opened the list page
    When I turn off the sound "#bonk"
    And 1 hour passes
    Then Rookwood sees the sounds "#airhorn, #bonk" on the list page
    When 1 day passes
    Then Rookwood sees the sounds "#airhorn" on the list page
    When I close ShowSteward
    And 90 days pass
    Then the list page says "This list isn't available right now"

  @core @sounds/list-page-only-mine
  Scenario: Nobody else can take over my page
    Given "A page listing your sounds" is on
    When somebody signed in to Twitch as "OtherStreamer" tries to change my list page
    Then they are refused
    And the list page has:
      | sound    | wait       |
      | #airhorn | 45 seconds |
      | #bonk    | 30 seconds |

  @core @sounds/list-page-out-of-date
  Scenario: I am told when the page couldn't be changed
    Given "A page listing your sounds" is on
    When the relay doesn't answer
    And I turn off the sound "#bonk"
    And 12 seconds pass
    Then "Sounds' Settings" says "Your list page may be out of date"
    And "Sounds' Settings" says "Try now"

  @core @sounds/names-in-chat @sounds/link-in-chat @sounds/answer-waits
  Scenario: #sounds is answered with the names, or the link, every 30 seconds at most
    When Kettle_Kat says "#sounds" in chat
    Then ShowSteward says "Sounds you can play: #bonk, #airhorn" in chat
    When 29 seconds pass
    And Rookwood says "#sounds" in chat
    Then nothing is said in chat
    When 1 second passes
    And Rookwood says "#sounds" in chat
    Then ShowSteward says "Sounds you can play: #bonk, #airhorn" in chat
    When I turn on "A page listing your sounds"
    And 30 seconds pass
    And Kettle_Kat says "#sounds" in chat
    Then ShowSteward says "Sounds you can play: showsteward.com/sounds/kettleone" in chat

  @core @sounds/no-answer
  Scenario: #sounds gets no answer when there is nothing to play
    When I turn off "Sounds on"
    And Kettle_Kat says "#sounds" in chat
    Then nothing is said in chat
    When I turn on "Sounds on"
    And I turn off the sound "#bonk"
    And I turn off the sound "#airhorn"
    And Kettle_Kat says "#sounds" in chat
    Then nothing is said in chat

  @core @sounds/many-names-fit
  Scenario: A long list still fits in one message
    Given I have 100 free sounds
    When Kettle_Kat says "#sounds" in chat
    Then ShowSteward answers 1 time
    And the answer names as many sounds as fit, and ends with "and … more"
