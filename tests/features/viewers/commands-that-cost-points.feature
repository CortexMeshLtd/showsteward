Feature: Commands that cost points

  Background:
    Given I am not live

  @screen @64/command-price @viewers/command-price-short-line @viewers/command-price-on-commands-page
  Scenario: Giving a command a price
    Given I have the command "!hype"
    When I open the command "!hype"
    And I open "When it runs"
    Then "When it runs" says "free"
    And "Costs points" is off
    And "Costs points" comes after "Cooldown"
    When I turn on "Costs points"
    Then "When it runs" says "100 Coins"
    When I open "Words when short"
    Then I can press:
      | button    |
      | {price}   |
      | {balance} |
    And the page says "Left empty, nothing is said and the command quietly doesn't run."
    When I open the Commands page
    Then "!hype" says "100 Coins"

  @screen @viewers/command-price-not-possible
  Scenario: A price nobody could pay is never saved
    Given I have the command "!hype" open
    When I open "When it runs"
    And I turn on "Costs points"
    And I type "0" in "Price"
    And I open the Commands page
    Then I am asked "Your changes to !hype aren't saved"
    And the page says "The price: write a whole number from 1 to"

  @core @64/live-price-paid @viewers/command-price-no-cooldown @viewers/command-price-cooldown-free
  Scenario: Paying, being short, and coming too soon
    Given I have the command "!hype", with:
      | what          | is         |
      | Reply in chat | Hype!      |
      | Costs points  | 100 Coins  |
      | Cooldown      | 30 seconds |
    And these people have Coins:
      | who        | has |
      | Kettle_Kat | 30  |
      | Rookwood   | 250 |
      | SubSam     | 250 |
    When Kettle_Kat says "!hype" in chat
    Then ShowSteward says "Kettle_Kat, !hype costs 100 Coins. You have 30." in chat
    When Rookwood says "!hype" in chat
    Then ShowSteward says "Hype!" in chat
    When SubSam says "!hype" in chat
    Then nothing is said in chat
    And these people have Coins:
      | who        | has |
      | Kettle_Kat | 30  |
      | Rookwood   | 150 |
      | SubSam     | 250 |

  @core @viewers/command-price-everyone-in-chat @viewers/command-price-by-hand @viewers/command-price-quiet @viewers/command-price-free-when-off
  Scenario: Who pays, and when it is free
    Given I have the command "!hype", with:
      | what          | is                              |
      | Reply in chat | Hype!                           |
      | Costs points  | 100 Coins, and quiet when short |
    And these people have Coins:
      | who            | has |
      | SubSam         | 250 |
      | ModMina        | 250 |
      | my own account | 100 |
    When Kettle_Kat says "!hype" in chat
    Then nothing is said in chat
    When these people chat:
      | who            | says  |
      | SubSam         | !hype |
      | ModMina        | !hype |
      | my own account | !hype |
    Then ShowSteward has said "Hype!" in chat 3 times
    And these people have Coins:
      | who            | has |
      | SubSam         | 150 |
      | ModMina        | 150 |
      | my own account | 0   |
    When I press "Run !hype" on my keyboard
    And I press "Run !hype" on my phone
    Then ShowSteward has said "Hype!" in chat 5 times
    And nobody's Coins change
    When I turn off "Viewer points"
    And Kettle_Kat says "!hype" in chat
    Then ShowSteward has said "Hype!" in chat 6 times

  @core @viewers/command-price-given-back
  Scenario: The price of something nobody saw goes back
    Given I have the command "!hype", with:
      | what         | is              |
      | Plays        | Marquee · Cheer |
      | Costs points | 100 Coins       |
    And I have the command "!party", with:
      | what  | is             |
      | Plays | Marquee · Raid |
    And "Alerts that arrive while panic is on" is set to "Let them go"
    And Kettle_Kat has 200 Coins
    When Rookwood says "!party" in chat
    And Kettle_Kat says "!hype" in chat
    And I set off panic
    And I undo panic
    Then Kettle_Kat has 200 Coins
    And Activity says "Kettle_Kat got 100 Coins back"

  @core @viewers/command-price-back-to-its-channel
  Scenario: A price goes back to the channel it was paid on
    Given I have the command "!hype", with:
      | what         | is              |
      | Plays        | Marquee · Cheer |
      | Costs points | 100 Coins       |
    And I have the command "!party", with:
      | what  | is             |
      | Plays | Marquee · Raid |
    And "Alerts that arrive while panic is on" is set to "Let them go"
    And Kettle_Kat has 200 Coins
    When Rookwood says "!party" in chat
    And Kettle_Kat says "!hype" in chat
    And I sign in to Twitch as "OtherStreamer"
    And I set off panic
    And I undo panic
    Then Activity says "Kettle_Kat gets 100 Coins back once the channel they paid on is signed in again"
    When I sign in to Twitch as "MyChannel"
    Then Kettle_Kat has 200 Coins
