Feature: The Integrations page

  @screen @44/integrations-services @44/coming-soon-services
  Scenario: Nothing is connected yet, and two services are coming soon
    Given nothing on the Integrations page is connected
    When I open the Integrations page
    Then the list "Available" starts with:
      | service        | says        |
      | Ko-fi          |             |
      | Tiltify        |             |
      | DonorDrive     |             |
      | Twitch charity |             |
      | StreamElements | Tips made through StreamElements. You paste one token from your StreamElements dashboard. |
      | Streamlabs     |             |
      | Throne         | Gifts from your wishlist. You paste one link into Throne. |
      | Buy Me a Coffee | Coffees, memberships, shop purchases, commissions and wishlist payments. You paste one link into Buy Me a Coffee. |
      | Patreon        | Coming soon |
      | Fourthwall     | Coming soon |
    And "Your currency" comes after "Available"
    And the page has none of these:
      | words     |
      | Connected |
      | Later     |
      | Planned   |
    And I can't press "Connect Patreon"
    And I can't press "Connect Fourthwall"
    When I open the Patreon page
    Then the page says:
      | words                                              |
      | Coming soon                                        |
      | Patreon is coming soon. It can't be connected yet. |
    And I can't press "Connect"
    And the page has no "Sign in with Patreon"
    When I open the Fourthwall page
    Then the page says:
      | words                                                 |
      | Coming soon                                           |
      | Fourthwall is coming soon. It can't be connected yet. |
    And I can't press "Connect"
    And the page has no "Sign in with Fourthwall"

  @core @donations/coming-soon-refused
  Scenario: A service that is coming soon can't be connected by any other way
    Given I have just installed ShowSteward
    When I start signing in to Patreon
    Then I am told "Patreon is coming soon. It can't be connected yet."
    And nothing is sent to Patreon

  @core @donations/throne-try-early
  Scenario Outline: Only a copy run from source, away from my own sign-ins, can try a service before it is ready
    Given my ShowSteward is <copy>, and is told to try Patreon
    When I start signing in to Patreon
    Then <what happens>

    Examples:
      | copy                                             | what happens                                                   |
      | run from source, with sign-ins of its own        | Patreon's sign-in opens in my browser                          |
      | run from source, with the sign-ins I stream with | I am told "Patreon is coming soon. It can't be connected yet." |
      | the one I installed                              | I am told "Patreon is coming soon. It can't be connected yet." |

  @screen @44/connected-cards
  Scenario: What a connected service's card says, and its buttons
    Given I follow "Build for SpecialEffect" on Tiltify
    And "Build for SpecialEffect" is at "£352.50 of £500.00"
    And StreamElements is connected
    And Kettle_Kat donated £3.00 on Ko-fi
    And Kettle_Kat donated £5.00 on Streamlabs
    When 2 minutes pass
    And I open the Integrations page
    Then these say:
      | what           | says                                                      |
      | Ko-fi          | Last event received 2 minutes ago · £3.00 from Kettle_Kat |
      | Tiltify        | Build for SpecialEffect · £352.50 raised of £500.00       |
      | StreamElements | No tips in the last 30 days                               |
      | Streamlabs     | Last donation 2 minutes ago · £5.00 from Kettle_Kat       |
    When I press "Test" on "Tiltify"
    Then I am told "Test Tiltify donation played"
    When I press "Manage" on "Tiltify"
    Then the Tiltify page opens

  @screen @44/disconnect-services @79/disconnect-asks-first @81/disconnect-asks-first
  Scenario Outline: Disconnecting asks first, and the service is back under Available
    Given only <service> is connected on the Integrations page
    And I am on the <service> page
    When I press "Disconnect"
    Then I am asked "Disconnect <service>?"
    And "Disconnect <service>?" says "<words>"
    When I answer "Stay connected"
    Then the page says "Connected"
    When I press "Disconnect"
    And I answer "Disconnect"
    Then I am told "<told>"
    When I open the Integrations page
    Then "<service>" is in the list "Available"
    And the page has no "Connected"

    Examples:
      | service        | words                                                        | told                                          |
      | Ko-fi          | Connecting again makes a new link.                           | Ko-fi disconnected. The link no longer works. |
      | Tiltify        | Your campaign carries on as normal.                          | Tiltify disconnected                          |
      | DonorDrive     | Your page carries on as normal.                              | DonorDrive disconnected                       |
      | Twitch charity | You stay signed in to Twitch, and the campaign carries on.   | Twitch charity disconnected                   |
      | StreamElements | Tips will stop playing alerts until you paste your JWT again. | StreamElements disconnected                  |
      | Streamlabs     | They still reach Streamlabs, and nothing changes there.      | Streamlabs disconnected                       |
      | Patreon        | Your alerts and rules are kept, and your campaign carries on as normal. | Patreon disconnected               |
      | Fourthwall     | Your alerts and rules are kept, and your shop carries on as normal. | Fourthwall disconnected                |
      | Throne         | Connecting again makes a new link.                           | Throne disconnected. The link no longer works. |
      | Buy Me a Coffee | Connecting again makes a new link.                          | Buy Me a Coffee disconnected. The link no longer works. |

  @screen @donations/pages-fit
  Scenario: Every service's page fits a small Studio, a portrait one and a big one
    Given I follow "Build for SpecialEffect" on Tiltify
    And StreamElements is connected
    And Streamlabs is connected
    And Kettle_Kat donated £3.00 on Ko-fi
    And Throne is connected
    And Buy Me a Coffee is connected
    When I open the Integrations page
    Then these pages fit in every size of window:
      | page           |
      | Integrations   |
      | Ko-fi          |
      | Tiltify        |
      | DonorDrive     |
      | Twitch charity |
      | StreamElements |
      | Streamlabs     |
      | Throne         |
      | Buy Me a Coffee |

  @screen @44/one-currency
  Scenario: I choose my currency in one place
    Given Ko-fi is connected
    And I am on the Integrations page
    When I choose "US dollars ($)" for "Your currency"
    And I open the General page
    Then the page says "US dollars ($). Set in Integrations, with your donations."
    When I press "Integrations" on "Currency"
    Then the Integrations page opens
    When I open the Ko-fi page
    Then "Send a test" has the words "US$5.00"
    When I open the Viewer points page
    Then the page says "ShowSteward converts no money, so a donation in another currency earns nothing"

  @core @donations/first-currency-from-region
  Scenario Outline: My currency starts as my computer's
    Given I have just installed ShowSteward
    And my computer's region is "<region>"
    When I start ShowSteward
    Then "Your currency" is set to "<currency>"

    Examples:
      | region             | currency                |
      | the United Kingdom | Pounds (£)              |
      | the United States  | US dollars ($)          |
      | Canada             | Canadian dollars (CA$)  |
      | Australia          | Australian dollars (A$) |
      | Ireland            | Euros (€)               |
      | Japan              | Pounds (£)              |

  @core @donations/no-money-converted
  Scenario: No money is ever converted
    Given Ko-fi is connected
    And "Your currency" is set to "Pounds (£)"
    And I have the goal "Mic fund", with:
      | what   | is        |
      | Counts | Donations |
      | Money  | GBP       |
      | So far | £10.00    |
    When Kettle_Kat donates US$5.00 on Ko-fi
    Then Kettle_Kat's donation alert plays with "US$5.00"
    And the goal "Mic fund" is at 10

  @core @donations/alert-sizes-in-my-currency
  Scenario: An alert's sizes count in my currency
    Given Ko-fi is connected
    And "Your currency" is set to "US dollars ($)"
    And the donation alert has:
      | what  | is            |
      | Sizes | US$20 or more |
    When Kettle_Kat donates US$19.99 on Ko-fi
    Then the size that plays is "the main alert"
    When all the alerts have played
    And Rookwood donates US$20.00 on Ko-fi
    Then the size that plays is "US$20 or more"
