Feature: My Tiltify campaign

  @core @42/tiltify-donation
  Scenario: From my list of campaigns to the first donation
    Given my campaigns on Tiltify are, oldest first:
      | campaign     | is            | total            | charity         |
      | Last year    | ended         | £900 of £1,000   | Cats Protection |
      | Cats in hats | running       | £0 of £1,000     | Cats Protection |
      | Our team     | a team's      | £50 of £5,000    |                 |
      | Next year    | not published | £0 of £1,000     | Cats Protection |
    And Kettle_Kat donated £10.00 on Tiltify
    When I sign in to Tiltify
    Then I can choose these for "Which campaign?":
      | choice                |
      | Our team, a team's    |
      | Cats in hats          |
      | Last year             |
    When I follow "Last year" on Tiltify
    Then I am told '"Last year" has ended on Tiltify. Choose a campaign that is still running.'
    When I follow "Cats in hats" on Tiltify
    Then "Cats in hats" is at "£10 of £1,000"
    And no alert plays
    When Kettle_Kat donates £12.50 on Tiltify with "Go on!"
    Then Kettle_Kat's donation alert plays with "£12.50"
    And viewers see "Go on!"
    And Activity says "Kettle_Kat gave £12.50 to Cats Protection through Tiltify"

  @core @42/signed-in-after-hours
  Scenario: I am still signed in after three hours closed
    Given I follow "Cats in hats" on Tiltify
    And I closed ShowSteward
    When 3 hours pass
    And Kettle_Kat donates £5.00 on Tiltify
    And I start ShowSteward
    Then Tiltify is connected
    And Tiltify's recent events are:
      | who        | amount |
      | Kettle_Kat | £5.00  |

  @screen @44/tiltify-set-up
  Scenario: Signing in, following a campaign, and following another
    Given I have these campaigns on Tiltify:
      | campaign              | total              | milestone            |
      | Build for SpecialEffect | £340.00 of £500.00 | Dye my hair at £400  |
      | Winter Build-a-thon   | £20.00 of £250.00  | Karaoke at £100      |
    And I am on the Tiltify page
    When I press "Sign in with Tiltify"
    Then "tiltify.com" opens in my browser
    And the page says "Waiting for Tiltify."
    When I sign in to Tiltify
    And I choose "Build for SpecialEffect"
    And I press "Follow this campaign"
    Then the page says:
      | words                   |
      | Connected               |
      | Build for SpecialEffect |
      | £340.00 of £500.00      |
      | Dye my hair £400.00     |
    When I press "Change campaign"
    And I choose "Winter Build-a-thon"
    And I press "Follow this campaign"
    Then the page says:
      | words               |
      | Winter Build-a-thon |
      | £20.00 of £250.00   |

  @screen @donations/no-tiltify-campaigns
  Scenario: I have no published campaign
    Given I have no campaigns on Tiltify
    And I am on the Tiltify page
    When I sign in to Tiltify
    Then the page says "No published campaigns on Tiltify yet"
    And I can press "Look again"

  @by-hand @donations/real-tiltify @donations/tiltify-password-store @donations/pc-really-sleeps @to-build
  Scenario: The real Tiltify, a closed ShowSteward and a PC that really sleeps
    Given I have a published campaign on Tiltify
    When I sign in to Tiltify from ShowSteward and follow the campaign
    Then its real total, goal and milestones show
    When I close ShowSteward for 3 hours and open it again
    Then the Tiltify page says "Connected" without signing in
    When my PC sleeps, somebody donates to the campaign, and I wake my PC
    Then the donation's alert plays within a minute
